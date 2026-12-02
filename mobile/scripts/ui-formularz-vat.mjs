// Regresja kalkulator → formularz na lokalnym eksporcie Expo z kontem testowym.
// Uruchom: node scripts/ui-formularz-vat.mjs <adres strony> <adres API> <tytuł zapisanego przetargu>
// Środowisko: QA_EMAIL, QA_PASSWORD oraz PLAYWRIGHT_CORE (jak w ui-katalog.mjs).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const [site, api, tender] = process.argv.slice(2);
const origins = new Set([site, api].map(value => {
  const url = new URL(value);
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Wymagany serwer lokalny');
  return url.origin;
}));
assert.ok(tender && process.env.QA_EMAIL && process.env.QA_PASSWORD, 'Podaj przetarg i dane konta testowego');
const login = await fetch(api.replace(/\/$/, '') + '/auth/login', {
  method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: process.env.QA_EMAIL, password: process.env.QA_PASSWORD }),
});
assert.equal(login.status, 200);
const { token } = await login.json();
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const context = await browser.newContext({ locale: 'pl-PL', viewport: { width: 390, height: 844 } });
  await context.route('**/*', route => origins.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
  await context.addInitScript(token => {
    localStorage.setItem('przetargai_token', token);
    localStorage.setItem('przetargai.onboarding_pominiety', '1');
  }, token);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const click = text => page.getByText(text, { exact: true }).filter({ visible: true }).last().click();
  for (const vat of [0, 5, 8, 23]) {
    await page.goto(site);
    await click('Konto');
    await click('Wszystkie narzędzia');
    await page.getByRole('button', { name: 'Zapisane przetargi', exact: true }).click();
    await click(tender);
    await page.getByText(/^Narzędzia do tej oferty/).filter({ visible: true }).click();
    await click('Kalkulator ceny ofertowej');
    await page.getByRole('textbox', { name: 'Materiał / dostawy (zł)', exact: true }).fill('1000');
    await click(vat + '%');
    await click('Wstaw tę cenę do formularza ofertowego');
    await page.getByText('2. Ta oferta', { exact: true }).filter({ visible: true }).waitFor();
    const oferta = await page.evaluate(() => {
      const key = Object.keys(localStorage).find(key => key.startsWith('przetargai.dokumenty-oferty.'));
      return JSON.parse(localStorage.getItem(key)).oferta;
    });
    assert.equal(oferta.vatProc, vat);
    assert.equal(oferta.cenaNetto, '1000,00');
  }
  assert.deepEqual(errors, []);
  console.log('OK: formularz zachowuje cenę netto i stawki VAT 0%, 5%, 8%, 23%.');
} finally {
  await browser.close();
}
