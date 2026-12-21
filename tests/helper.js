// Открывает настоящий index.html в браузере с вымышленными данными и замороженной датой старта.
const fs = require('node:fs'), path = require('node:path');
const { test, before, after } = require('node:test');
const { chromium } = require('playwright');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const TODAY = '2026-03-18'; // среда
const K = { clients: 'cargo_crm_clients_v1', shipments: 'cargo_crm_shipments_v1', batches: 'cargo_crm_batches_v1', rate: 'cargo_crm_rate_v1', taxRate: 'cargo_crm_tax_v1' };

const client = (id, x = {}) => ({ id, code: id, name: 'Тест ' + id, phone: '', city: 'Астана', created: 1, tariff: null, ...x });
const ship = (id, x = {}) => ({ id, clientId: 'AST1001', date: '2026-03-10', weight: 10, parcels: 1, amount: 10000, status: 'wait', created: 1, ...x });
const issued = (id, x = {}) => ship(id, { status: 'issued', issuedDate: '2026-03-12', pays: [], ...x });
const batch = (id, x = {}) => ({ id, number: id, date: '2026-03-10', totalWeight: 100, cost: 600, rate: 1000, created: 1, ...x });
const pay = (p, a, x = {}) => ({ p, d: '2026-03-12', a, m: 'cash', ...x });

let browser;
function useBrowser(){
  before(async () => { browser = await chromium.launch(); });
  after(async () => { await browser.close(); });
}

// crm('название', данные, async app => {...}): у каждого теста своя чистая база
function crm(name, seed, fn, opts = {}){
  test(name, opts, async () => {
    const ctx = await browser.newContext({ timezoneId: 'Asia/Almaty', locale: 'ru-RU' });
    try {
      const page = await ctx.newPage(), errors = [];
      page.setDefaultTimeout(5000);
      page.on('pageerror', e => errors.push(e.message));
      await page.clock.install({ time: new Date(TODAY + 'T12:00:00+05:00') });
      // Интернет не нужен: отдаём только саму страницу
      await page.route('**/*', r => r.request().url() === 'http://localhost/' ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: HTML }) : r.abort());
      const data = { clients: [client('AST1001')], shipments: [], batches: [], rate: 1000, taxRate: 3, ...seed };
      await page.addInitScript(([K, data]) => { if (!localStorage.getItem(K.clients)) for (const k in K) localStorage.setItem(K[k], JSON.stringify(data[k])); }, [K, data]);
      await page.goto('http://localhost/');
      const app = {
        page,
        // Защита от двойных нажатий держит кнопку 800 мс: проматываем часы перед каждым кликом
        click: async sel => { await page.clock.fastForward(1100); await page.locator(sel).click(); },
        confirm: async () => { for (let i = 0; i < 2; i++) await app.click('#dlgYes'); },
        card: id => page.evaluate(id => { openCard(id); }, id),
        tab: name => page.evaluate(n => { showTab(n); }, name),
        ships: () => page.evaluate(k => JSON.parse(localStorage.getItem(k)), K.shipments),
        ship: async id => (await app.ships()).find(s => s.id === id),
        sums: id => page.evaluate(id => { const { dueSum, dueDone, doneSum, waitSum, total } = summary(shipsOf(id)); return { dueSum, dueDone, doneSum, waitSum, total }; }, id),
        // Число из плитки на экране: «Выручка» -> 30000
        tile: async (box, label) => {
          const t = await page.locator(box + ' .stat').filter({ has: page.getByText(label, { exact: true }) }).locator('b').first().textContent();
          return Number(t.replace(/[^\d,.\-−]/g, '').replace('−', '-').replace(',', '.'));
        },
      };
      await fn(app);
      if (errors.length) throw new Error('Ошибки на странице: ' + errors.join('; '));
    } finally { await ctx.close(); }
  });
}
module.exports = { crm, useBrowser, client, ship, issued, batch, pay, TODAY };
