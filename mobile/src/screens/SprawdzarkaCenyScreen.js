import { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, TextInput } from 'react-native';
import { bezJednostkiLiczbowej } from '../lib/walidacjaLiczb';
import Screen from '../components/Screen';
import TextField from '../components/TextField';
import Button from '../components/Button';
import { useTheme, useStyle, tworzStyle } from '../context/ThemeContext';
import { spacing, radius } from '../theme';
import { sprawdzFormularz, walidujFormularz, maBladPozycji, formatujPLN } from '../lib/sprawdzarkaCeny';
import { parsujPozycjeFormularza, naWierszeSprawdzarki } from '../lib/parserPozycji';
import * as storage from '../lib/storage';
import { wczytajKontroleOferty, zapiszKontroleOferty } from '../lib/kontrolaOferty';

/**
 * „SPRAWDZARKA FORMULARZA CENOWEGO". Liczy każdą pozycję poprawnie (ilość × cena, VAT, brutto)
 * i porównuje z wartością wpisaną w formularzu — wskazuje wiersze, które się nie zgadzają.
 * Błąd rachunkowy = poprawa albo odrzucenie. Cała arytmetyka w lib/sprawdzarkaCeny.js.
 */

/** Kompaktowe pole liczbowe z komunikatem błędu jak w TextField. */
function Pole({ styles, kolory, etykieta, value, onChangeText, flex, error }) {
  return (
    <View style={[styles.pole, flex ? { flex } : null]}>
      <Text style={styles.poleLabel}>{etykieta}</Text>
      <TextInput
        style={[styles.poleInput, error && styles.poleInputBlad]}
        value={value}
        onChangeText={(t) => onChangeText(bezJednostkiLiczbowej(t))}
        placeholder="0"
        placeholderTextColor={kolory.textMuted}
        keyboardType="decimal-pad"
        accessibilityLabel={etykieta}
      />
      {error ? <Text style={styles.poleBlad}>{error}</Text> : null}
    </View>
  );
}

export default function SprawdzarkaCenyScreen({ route }) {
  const { kolory } = useTheme();
  const styles = useStyle(tworzStyleSprawdzarki);
  const nazwa = route?.params?.nazwa ?? null;
  const tenderId = route?.params?.tenderId ?? null;
  const licznik = useRef(1);
  const [wklejka, setWklejka] = useState('');
  const [wklejkaInfo, setWklejkaInfo] = useState(null);

  const [wiersze, setWiersze] = useState([
    { id: 'w0', nazwa: '', ilosc: '', cenaJedn: '', vat: '23', wartoscPodana: '' },
  ]);

  const ustaw = (id, pole, v) => setWiersze((prev) => prev.map((w) => (w.id === id ? { ...w, [pole]: v } : w)));
  const dodaj = () => setWiersze((prev) => [...prev, { id: `w${licznik.current++}`, nazwa: '', ilosc: '', cenaJedn: '', vat: '23', wartoscPodana: '' }]);
  const usun = (id) => setWiersze((prev) => (prev.length > 1 ? prev.filter((w) => w.id !== id) : prev));

  // „Wklej pozycje z SWZ": tabela z PDF/Worda/Excela → wiersze (parser w lib/parserPozycji.js).
  const wklejPozycje = () => {
    const pozycje = parsujPozycjeFormularza(wklejka);
    if (!pozycje.length) {
      setWklejkaInfo('Nie rozpoznałem żadnej pozycji — wklej wiersze w układzie „lp | nazwa | jm | ilość" albo tekst „1. Nazwa m2 450".');
      return;
    }
    const nowe = naWierszeSprawdzarki(pozycje, { vat: '23', odId: licznik.current });
    licznik.current += nowe.length;
    setWiersze((prev) => {
      const pusty = (w) => !w.nazwa && !w.ilosc && !w.cenaJedn && !w.wartoscPodana;
      return [...prev.filter((w) => !pusty(w)), ...nowe];
    });
    setWklejkaInfo(`Wstawiono ${pozycje.length} pozycji. Uzupełnij ceny jednostkowe — resztę policzymy.`);
    setWklejka('');
  };

  const wynik = sprawdzFormularz(wiersze);
  // Walidacja pól liczbowych — logika i komunikaty PL wyłącznie z lib (bez duplikacji w ekranie).
  // Klucze błędów per pozycja: `${pole}_${indeks}`; `wynik.bledy` to osobno niezgodności rachunkowe.
  const { bledy: bledyPol, maBledy } = walidujFormularz(wiersze);

  // Formularz policzony i bez błędów → punkt „Formularz cenowy bez błędów" w Kontroli przed
  // wysłaniem tego przetargu odhacza się sam (zapis raz na zgodny stan, nie przy każdym renderze).
  const odhaczono = useRef(false);
  const zgodny = !maBledy && wynik.aktywnych > 0 && wynik.liczbaBledow === 0;
  useEffect(() => {
    if (!tenderId || !zgodny) { odhaczono.current = false; return; }
    if (odhaczono.current) return;
    odhaczono.current = true;
    wczytajKontroleOferty(storage, tenderId)
      .then((w) => { const z = new Set(w); z.add('formularz_cenowy'); return zapiszKontroleOferty(storage, tenderId, z); })
      .catch(() => {});
  }, [tenderId, zgodny]);

  return (
    <Screen scroll>
      <Text style={styles.wstep}>
        Przepisz pozycje formularza cenowego. Policzymy każdą poprawnie i pokażemy, gdzie Twoja
        wartość się NIE zgadza — błąd rachunkowy albo zła stawka VAT potrafi Cię wykluczyć.
      </Text>
      {nazwa ? <Text style={styles.postepowanie}>{nazwa}</Text> : null}

      <View style={styles.wklejkaBlok}>
        <Text style={styles.wklejkaTytul}>Wklej pozycje z SWZ zamiast przepisywać</Text>
        <TextField
          label="Tabela formularza cenowego (z PDF, Worda lub Excela)"
          value={wklejka}
          onChangeText={(v) => { setWklejka(v); setWklejkaInfo(null); }}
          multiline
          inputStyle={styles.wklejkaPole}
          hint="Rozpoznajemy lp, nazwę, jednostkę, ilość, a gdy są — cenę i wartość"
          autoCapitalize="none"
        />
        <Button title="Wstaw pozycje" variant="ghost" onPress={wklejPozycje} disabled={!wklejka.trim()} />
        {wklejkaInfo ? <Text style={styles.wklejkaInfo}>{wklejkaInfo}</Text> : null}
      </View>

      {/* Przy błędnych polach nie pokazujemy sum — liczyłyby się z wyzerowanych wartości. */}
      {maBledy ? (
        <Text style={styles.bladInfo}>Popraw pola oznaczone na czerwono — wtedy policzymy sumy formularza.</Text>
      ) : wynik.aktywnych > 0 ? (
        <View style={[styles.hero, wynik.liczbaBledow > 0 && { backgroundColor: kolory.dangerTlo, borderColor: kolory.danger }]}>
          <View style={styles.heroRzad}>
            <Text style={styles.heroLab}>Suma netto</Text><Text style={styles.heroVal}>{formatujPLN(wynik.sumaNetto)}</Text>
          </View>
          <View style={styles.heroRzad}>
            <Text style={styles.heroLab}>VAT</Text><Text style={styles.heroVal}>{formatujPLN(wynik.sumaVat)}</Text>
          </View>
          <View style={[styles.heroRzad, styles.heroFinal]}>
            <Text style={styles.heroLabFinal}>Suma brutto</Text><Text style={styles.heroValFinal}>{formatujPLN(wynik.sumaBrutto)}</Text>
          </View>
          {wynik.liczbaBledow > 0 ? (
            <Text style={styles.alarm}>
              ⚠ {wynik.liczbaBledow} {wynik.liczbaBledow === 1 ? 'niezgodność' : 'niezgodności'} — popraw wiersze oznaczone na czerwono.
            </Text>
          ) : (
            <Text style={styles.zgodne}>Wszystkie policzone pozycje zgadzają się rachunkowo ✓</Text>
          )}
        </View>
      ) : null}

      {wynik.pozycje.map((p, i) => {
        const w = wiersze[i];
        const bladPozycji = maBladPozycji(bledyPol, i);
        return (
          <View key={w.id} style={[styles.wiersz, (p.bladWartosci || bladPozycji) && { borderColor: kolory.danger }]}>
            <View style={styles.wierszGora}>
              <TextInput
                style={styles.wierszNazwa}
                value={w.nazwa}
                onChangeText={(t) => ustaw(w.id, 'nazwa', t)}
                placeholder={`Pozycja ${i + 1}`}
                placeholderTextColor={kolory.textMuted}
                accessibilityLabel="Nazwa pozycji"
              />
              {wiersze.length > 1 ? (
                <Pressable accessibilityRole="button" onPress={() => usun(w.id)} hitSlop={10} accessibilityLabel="Usuń pozycję">
                  <Text style={styles.usun}>✕</Text>
                </Pressable>
              ) : null}
            </View>

            <View style={styles.polaRzad}>
              <Pole styles={styles} kolory={kolory} etykieta="Ilość" value={w.ilosc} onChangeText={(v) => ustaw(w.id, 'ilosc', v)} flex={1} error={bledyPol[`ilosc_${i}`]} />
              <Pole styles={styles} kolory={kolory} etykieta="Cena jedn. netto" value={w.cenaJedn} onChangeText={(v) => ustaw(w.id, 'cenaJedn', v)} flex={1.3} error={bledyPol[`cenaJedn_${i}`]} />
              <Pole styles={styles} kolory={kolory} etykieta="VAT %" value={w.vat} onChangeText={(v) => ustaw(w.id, 'vat', v)} flex={0.8} error={bledyPol[`vat_${i}`]} />
            </View>

            <Pole styles={styles} kolory={kolory} etykieta="Wartość netto z Twojego formularza (opcjonalnie)" value={w.wartoscPodana} onChangeText={(v) => ustaw(w.id, 'wartoscPodana', v)} error={bledyPol[`wartoscPodana_${i}`]} />

            {p.maDane && !bladPozycji ? (
              <View style={styles.wynikWiersza}>
                <Text style={styles.wynikTekst}>
                  = {formatujPLN(p.obliczona)} netto · VAT {formatujPLN(p.vatKwota)} · brutto {formatujPLN(p.brutto)}
                </Text>
                {p.podana !== null ? (
                  p.bladWartosci ? (
                    <Text style={styles.bladWiersza}>✗ W formularzu masz {formatujPLN(p.podana)} — powinno być {formatujPLN(p.obliczona)}.</Text>
                  ) : (
                    <Text style={styles.okWiersza}>✓ Zgadza się z formularzem.</Text>
                  )
                ) : null}
              </View>
            ) : null}
          </View>
        );
      })}

      <Button title="+ Dodaj pozycję" variant="ghost" onPress={dodaj} style={styles.dodaj} />

      <Text style={styles.stopka}>
        Sprawdzamy arytmetykę i VAT z Twoich danych — nie zna faktycznego formularza ani obmiaru.
        Zweryfikuj też jednostki i kompletność pozycji wg SWZ. To pomocnik, nie kosztorys.
      </Text>
    </Screen>
  );
}

const tworzStyleSprawdzarki = tworzStyle((k) => ({
  wklejkaBlok: { backgroundColor: k.surface, borderRadius: radius.md, borderWidth: 1, borderColor: k.border, padding: spacing.md, marginBottom: spacing.md },
  wklejkaTytul: { fontSize: 15, fontWeight: '700', color: k.text, marginBottom: spacing.sm },
  wklejkaPole: { minHeight: 96, paddingTop: 12, textAlignVertical: 'top' },
  wklejkaInfo: { fontSize: 13, color: k.textMuted, lineHeight: 18, marginTop: spacing.sm },
  wstep: { fontSize: 14, color: k.textMuted, lineHeight: 21, marginBottom: spacing.md },
  postepowanie: { fontSize: 15, fontWeight: '800', color: k.text, marginBottom: spacing.sm, lineHeight: 20 },

  hero: { backgroundColor: k.wyroznienie, borderRadius: radius.lg, borderWidth: 1.5, borderColor: k.blue, padding: spacing.md, marginBottom: spacing.lg },
  heroRzad: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 5 },
  heroLab: { fontSize: 14, color: k.textMuted },
  heroVal: { fontSize: 15, fontWeight: '700', color: k.text, fontVariant: ['tabular-nums'] },
  heroFinal: { borderTopWidth: 1, borderTopColor: k.border, marginTop: 2, paddingTop: spacing.sm },
  heroLabFinal: { fontSize: 15, fontWeight: '800', color: k.text },
  heroValFinal: { fontSize: 18, fontWeight: '900', color: k.blue, fontVariant: ['tabular-nums'] },
  alarm: { fontSize: 13, fontWeight: '800', color: k.danger, marginTop: spacing.sm, lineHeight: 18 },
  zgodne: { fontSize: 13, fontWeight: '700', color: k.sukcesAkcent, marginTop: spacing.sm },
  bladInfo: { fontSize: 14, color: k.danger, fontWeight: '700', lineHeight: 20, marginBottom: spacing.lg },

  wiersz: { backgroundColor: k.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: k.border, padding: spacing.md, marginBottom: spacing.md },
  wierszGora: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  wierszNazwa: { flex: 1, fontSize: 15, fontWeight: '800', color: k.text, paddingVertical: 4 },
  usun: { fontSize: 16, color: k.textMuted, fontWeight: '700', paddingHorizontal: 4 },

  polaRzad: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  pole: {},
  poleLabel: { fontSize: 11, fontWeight: '700', color: k.textMuted, marginBottom: 4 },
  poleInput: {
    borderWidth: 1.5, borderColor: k.border, borderRadius: radius.md, paddingHorizontal: 10, paddingVertical: 10,
    fontSize: 15, color: k.text, backgroundColor: k.surface, fontVariant: ['tabular-nums'],
  },
  poleInputBlad: { borderColor: k.danger },
  poleBlad: { fontSize: 11, color: k.danger, marginTop: 3, lineHeight: 14 },

  wynikWiersza: { marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: k.border },
  wynikTekst: { fontSize: 13, color: k.text, fontWeight: '600', fontVariant: ['tabular-nums'], lineHeight: 18 },
  bladWiersza: { fontSize: 13, fontWeight: '800', color: k.danger, marginTop: 4, lineHeight: 18 },
  okWiersza: { fontSize: 13, fontWeight: '700', color: k.sukcesAkcent, marginTop: 4 },

  dodaj: { marginTop: 2 },
  stopka: { fontSize: 12, color: k.textMuted, lineHeight: 17, marginTop: spacing.lg, fontStyle: 'italic' },
}));
