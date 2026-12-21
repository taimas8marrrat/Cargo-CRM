const assert = require('node:assert/strict');
const { crm, useBrowser, client, ship, issued, batch, pay } = require('./helper');
useBrowser();
const debts = a => a.page.evaluate(() => debtors().map(x => ({ code: x.c.code, sum: x.sum, days: x.d, n: x.l.length })));

crm('в должниках только выданное и неоплаченное, большие долги сверху', {
  clients: [client('AST1001'), client('AST1002'), client('AST1003'), client('AST1004')],
  shipments: [
    issued('a1', { amount: 5000, pays: [pay('A', 1000)], issuedDate: '2026-03-14' }),
    issued('a2', { amount: 2000, issuedDate: '2026-03-08' }),
    ship('a3', { amount: 9000 }),
    issued('b1', { clientId: 'AST1002', amount: 20000 }),
    issued('c1', { clientId: 'AST1003', pays: [pay('C', 10000)] }),
    ship('d1', { clientId: 'AST1004' }),
  ],
}, async a => {
  assert.deepEqual(await debts(a), [
    { code: 'AST1002', sum: 20000, days: 6, n: 1 },
    { code: 'AST1001', sum: 6000, days: 10, n: 2 },
  ]);
  assert.match((await a.page.textContent('#debtTxt')).replace(/\s/g, ' '), /2 клиентов, 26 000 ₸/);
});

crm('старые выданные посылки без поля оплат считаются оплаченными', { shipments: [issued('s1', { pays: undefined })] }, async a => {
  assert.deepEqual(await debts(a), []);
  assert.equal((await a.sums('AST1001')).dueSum, 0);
});

crm('выдача без оплаты создаёт долг, оплата его убирает', { shipments: [ship('s1')] }, async a => {
  assert.deepEqual(await debts(a), []);
  await a.card('AST1001');
  await a.click('[data-issue="s1"]');
  assert.deepEqual(await debts(a), [{ code: 'AST1001', sum: 10000, days: 0, n: 1 }]);
  await a.click('[data-pay="s1"]'); await a.click('#pYes');
  assert.deepEqual(await debts(a), []);
});

crm('предоплата больше суммы не делает долг отрицательным и не гасит чужую посылку', { shipments: [issued('s1', { pays: [pay('A', 12000)] }), issued('s2', { amount: 3000 })] }, async a => {
  assert.equal((await a.sums('AST1001')).dueDone, 3000);
});

crm('собственник не попадает в должники, гость без кода тоже', {
  clients: [client('AST1001', { owner: true })], batches: [batch('b1')],
  shipments: [issued('s1', { batchId: 'b1', amount: 6000, fz: true }), ship('g1', { clientId: '', guest: 'Гость' })],
}, async a => { assert.deepEqual(await debts(a), []); });

crm('текст напоминания подставляет сумму, дни и число посылок', { shipments: [issued('s1', { parcels: 3, amount: 12500 })] }, async a => {
  const t = (await a.page.evaluate(() => debtText(debtors()[0]))).replace(/[^\S\n]/g, ' ');
  assert.match(t, /12 500 ₸ \(3 пос\.\), не оплачено уже 6 дн/);
});

crm('долг переживает перезагрузку страницы', { shipments: [ship('s1')] }, async a => {
  await a.card('AST1001');
  await a.click('[data-issue="s1"]');
  await a.page.reload();
  assert.equal((await debts(a))[0].sum, 10000);
});
