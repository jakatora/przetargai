import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rodzajDokumentu, noweDokumenty, alertNowychDokumentow } from '../src/lib/noweDokumenty.js';

/*
 * Nowe dokumenty w zapisanym przetargu (2026-11-01). Nazwy plików — prawdziwe z e-Zamówień
 * (postępowania BZP z terminem 2–5.11.2026).
 */
test('rodzaj dokumentu po nazwie (prawdziwe nazwy z e-Zamówień)', () => {
  const r = (nazwa) => rodzajDokumentu({ nazwa });
  assert.deepEqual(['Wyjaśnienie treści SWZ z dnia 30.10.2026r', 'Odpowiedź na pytania Wykonawcy', 'Odpowiedzi na pytania', 'odpowiedź na zapytanie'].map(r), ['wyjasnienia', 'wyjasnienia', 'wyjasnienia', 'wyjasnienia']);
  assert.deepEqual(['Modyfikacja nr 1', 'ZP_5_2025_AKTUALIZACJA_DOKUMENÓWY_ZAMÓWIENIA', 'Zmiana treści SWZ'].map(r), ['zmiana', 'zmiana', 'zmiana']);
  assert.deepEqual(['Informacja z otwarcia ofert', 'Kwota jaką zamawiający zamierza przeznaczyć', 'Zawiadomienie o wyborze najkorzystniejszej oferty'].map(r), ['otwarcie', 'otwarcie', 'rozstrzygniecie']);
  assert.deepEqual(['Specyfikacja Warunków Zamówienia', 'Zał. nr 1 do SWZ - Formularz ofertowy', 'Ogłoszenie o zamówieniu'].map(r), ['inne', 'inne', 'inne']);
});

test('co jest nowe: pierwszy raz — opublikowane po zapisaniu; potem — nieznane id', () => {
  const dok = [
    { id: 'ocds-1_1', nazwa: 'SWZ', opublikowano: '2026-10-14T10:00:00Z' },
    { id: 'ocds-1_2', nazwa: 'Wyjaśnienia treści SWZ nr 1', opublikowano: '2026-10-29T12:00:00Z' },
  ];
  assert.deepEqual(noweDokumenty(dok, { zapisanoO: '2026-10-20T08:00:00Z' }).map((d) => d.id), ['ocds-1_2']);
  assert.deepEqual(noweDokumenty(dok, { znane: ['ocds-1_1', 'ocds-1_2'] }), []);
  assert.deepEqual(noweDokumenty([...dok, { id: 'ocds-1_3', nazwa: 'Modyfikacja nr 1' }], { znane: ['ocds-1_1', 'ocds-1_2'] }).map((d) => d.id), ['ocds-1_3']);
  assert.deepEqual(noweDokumenty(dok, {}), [], 'bez znanej listy i daty zapisu — nic (nie alarmujemy o całej dokumentacji)');
});

test('alert: zmiana i wyjaśnienia są pilne, otwarcie ofert — „zobacz ceny konkurencji”; klucz stały', () => {
  const tender = { id: '2026~BZP_00500001~01', title: 'Remont dachu szkoły', organization: 'Gmina X', deadline: '2026-11-05T09:00:00Z' };
  const a = alertNowychDokumentow({ tender, nowe: [{ id: 'ocds-1_3', nazwa: 'Wyjaśnienia treści SWZ nr 1' }, { id: 'ocds-1_4', nazwa: 'Modyfikacja nr 1' }] });
  assert.deepEqual([a.typ, a.ton, a.klucz, a.tender_id], ['nowe_dokumenty', 'ostrzezenie', 'dok_2026~BZP_00500001~01_ocds-1_4', tender.id]);
  assert.match(a.tresc.pl, /^Zamawiający opublikował zmianę SWZ lub jej załączników, wyjaśnienia treści SWZ \(2\)\. Sprawdź przed złożeniem oferty/);
  // Tytuł mówi, co się stało (2026-11-10) — widać go w pushu na zablokowanym ekranie.
  assert.equal(a.tytul.pl, 'Zmieniono SWZ w zapisanym przetargu: Remont dachu szkoły');
  const tytul = (nazwy, opcje = {}) => alertNowychDokumentow({ tender, nowe: nazwy.map((nazwa, i) => ({ id: `t-${i}`, nazwa })), ...opcje }).tytul.pl;
  assert.equal(tytul(['Zmiana terminu składania ofert', 'SWZ po zmianie']), 'Zmieniono SWZ i termin ofert w zapisanym przetargu: Remont dachu szkoły');
  assert.equal(tytul(['Zmiana terminu składania ofert']), 'Nowy termin ofert w zapisanym przetargu: Remont dachu szkoły');
  assert.equal(tytul(['Odpowiedzi na pytania']), 'Wyjaśnienia SWZ w zapisanym przetargu: Remont dachu szkoły');
  assert.equal(tytul(['Informacja z otwarcia ofert'], { zapisany: false }), 'Otwarcie ofert w przetargu z Twojej listy: Remont dachu szkoły');
  assert.equal(tytul(['Plik bez opisu']), 'Nowe dokumenty w zapisanym przetargu: Remont dachu szkoły');
  const o = alertNowychDokumentow({ tender, nowe: [{ id: 'ocds-1_5', nazwa: 'Informacja z otwarcia ofert' }] });
  assert.equal(o.ton, 'neutral');
  assert.match(o.tresc.pl, /informację z otwarcia ofert \(1\)\. Zobacz, jakie ceny dali konkurenci\./);
  assert.equal(alertNowychDokumentow({ tender, nowe: [] }), null);
});

test('produkcja 1.11: zmiana terminu i komunikaty osobno; pierwszy odczyt bez zwykłej dokumentacji (SWZ, załączniki)', () => {
  const r = (nazwa) => rodzajDokumentu({ nazwa });
  assert.deepEqual(['Zmiana treści SWZ oraz Zmiana terminu sładania ofert', 'Przedłużenie terminu składania ofert', 'Informacja nr 1 dla Wykonawców', 'Informacja Zamawiającego (1) o nieobowiązkowej wizji lokalnej'].map(r), ['termin', 'termin', 'informacja', 'informacja']);
  const pozniej = new Date(Date.now() + 60_000).toISOString();
  const dok = [{ id: 'd_1', nazwa: 'SWZ', opublikowano: pozniej }, { id: 'd_2', nazwa: 'załącznik nr 1', opublikowano: pozniej }, { id: 'd_3', nazwa: 'Zmiana terminu składania ofert', opublikowano: pozniej }];
  assert.deepEqual(noweDokumenty(dok, { zapisanoO: new Date().toISOString() }).map((d) => d.id), ['d_3']);
  assert.deepEqual(noweDokumenty(dok, { znane: [] }).map((d) => d.id), ['d_1', 'd_2', 'd_3'], 'przy znanej liście nowość to każdy nowy plik');
  const a = alertNowychDokumentow({ tender: { id: 't' }, nowe: [dok[2]] });
  assert.deepEqual([a.ton, a.tresc.pl.startsWith('Zamawiający opublikował zmianę terminu składania ofert (1).')], ['ostrzezenie', true]);
});

test('podsumowanie zmian na kartę: z całej listy, bez zwykłej dokumentacji → null', async () => {
  const { podsumowanieZmian } = await import('../src/lib/noweDokumenty.js');
  const p = podsumowanieZmian([
    { id: '1', nazwa: 'SWZ' }, { id: '2', nazwa: 'Wyjaśnienia treści SWZ nr 1', opublikowano: '2026-10-28T10:00:00Z' },
    { id: '3', nazwa: 'Informacja nr 1 dla Wykonawców', opublikowano: '2026-10-29T10:00:00Z' }, { id: '4', nazwa: 'Modyfikacja nr 1', opublikowano: '2026-10-30T09:00:00Z' },
    { id: '5', nazwa: 'Zmiana terminu składania ofert', opublikowano: '2026-10-30T12:00:00Z' },
  ]);
  assert.deepEqual(p, { wyjasnienia: 2, zmiany: 1, termin: 1, ostatnia_o: '2026-10-30T12:00:00Z' });
  assert.equal(podsumowanieZmian([{ id: '1', nazwa: 'SWZ' }, { id: '2', nazwa: 'Informacja z otwarcia ofert' }]), null);
});

test('rozstrzygnięcie i unieważnienie: oba języki odsyłają do zawiadomienia, nie wyliczają terminu KIO', () => {
  const tender = { id: 'bzp_9', title: 'Dostawa kruszywa', organization: 'Gmina X', deadline: '2026-03-26T08:00:00.000Z' };
  const przypadki = [
    { nazwa: 'Zawiadomienie o wyborze najkorzystniejszej oferty', pl: /Sprawdź, czy wybrano Twoją ofertę/, en: /Check whether your bid was selected/ },
    { nazwa: 'Unieważnienie postępowania', pl: /Postępowanie unieważnione/, en: /The procedure was cancelled/ },
  ];
  for (const { nazwa, pl, en } of przypadki) {
    const zPublikacja = (opublikowano) => alertNowychDokumentow({ tender, nowe: [{ id: 'd1', nazwa, opublikowano }] });
    // Publikacja przy zmianie czasu, przed weekendem lub brak daty nie zmieniają treści alertu.
    const a = zPublikacja('2026-03-28T22:30:00Z');
    assert.deepEqual(a, zPublikacja('2026-07-20T09:00:00Z'));
    assert.deepEqual(a, zPublikacja(null));
    assert.equal(a.ton, 'ostrzezenie');
    assert.match(a.tresc.pl, pl);
    assert.match(a.tresc.en, en);
    assert.match(a.tresc.pl, /sprawdź zawiadomienie od zamawiającego i właściwy termin/);
    assert.match(a.tresc.en, /check the buyer’s notification and the applicable deadline/);
    for (const tresc of Object.values(a.tresc)) {
      assert.ok(tresc.includes(nazwa));
      assert.doesNotMatch(tresc, /\b\d+\s*(?:dni|days)\b|\b\d{2}[./]\d{2}[./]\d{4}\b/);
    }
    assert.equal(a.pozycje[0].tender_id, tender.id);
    assert.equal(a.pozycje[0].deadline, tender.deadline, 'zachowuje prawdziwy termin ofert, nie zastępuje go datą KIO');
  }
});

test('otwarcie ofert z NIP-em konta w tabeli: „Twoja oferta … N. najtańsza z M”; bez NIP-u — same liczby', () => {
  const tender = { id: 'bzp_11', title: 'Plan miejscowy', organization: 'Gmina Y', deadline: '2026-10-30T08:00:00.000Z' };
  const nowe = [{ id: 'd5', nazwa: 'Informacja z otwarcia ofert', opublikowano: '2026-10-30T10:00:00.000Z' }];
  const otwarcie = { kwota: 300000, oferty: 3, cena_min: 185400, cena_max: 290587.5, czesci: false,
    ceny: [185400, 215275, 290587.5], ceny_nip: [{ nip: '6270027029', cena: 215275 }, { nip: '8130333566', cena: 290587.5 }] };
  const moj = alertNowychDokumentow({ tender, nowe, otwarcie, nipKonta: '627-002-70-29' });
  assert.match(moj.tresc.pl, /Twoja oferta: 215 275 zł — 2\. najtańsza z 3\./);
  assert.match(moj.tresc.en, /Your bid: PLN 215 275 — 2 of 3 by price\./);
  const obcy = alertNowychDokumentow({ tender, nowe, otwarcie, nipKonta: '5261040828' });
  assert.doesNotMatch(obcy.tresc.pl, /Twoja oferta/);
  assert.match(obcy.tresc.pl, /3 oferty z ceną/);
});
