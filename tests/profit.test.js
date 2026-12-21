const assert = require('node:assert/strict');
const { crm, useBrowser, client, ship, issued, batch, pay } = require('./helper');
useBrowser();
const info = (a, id) => a.page.evaluate(id => { const { theory, actual, payable, paid, cost, profitActual, profitTheory, rest, kgAll } = batchInfo(batches.find(b => b.id === id)); return { theory, actual, payable, paid, cost, profitActual, profitTheory, rest, kgAll }; }, id);
const owner = client('AST1002', { owner: true });

crm('прибыль партии: начислено минус себестоимость всего веса', {
  clients: [client('AST1001'), owner], batches: [batch('b1')],
  shipments: [
    issued('s1', { batchId: 'b1', weight: 40, amount: 40000 }),
    ship('s2', { batchId: 'b1', weight: 30, amount: 36000 }),
    ship('g1', { batchId: 'b1', weight: 10, amount: 10000, clientId: '', guest: 'Гость' }),
    ship('o1', { batchId: 'b1', weight: 15, amount: 0, clientId: 'AST1002' }), // 15 кг * 600 = 9000
    ship('x', { weight: 99, amount: 99000 }), // не из этой партии
  ],
}, async a => {
  assert.deepEqual(await info(a, 'b1'), { theory: 100000, actual: 95000, payable: 86000, paid: 40000, cost: 60000, profitActual: 35000, profitTheory: 40000, rest: 5, kgAll: 95 });
  await a.page.evaluate(() => { openBatch('b1'); });
  assert.equal(await a.tile('#bStats', 'Прибыль'), 35000);
  // 5 кг остатка * 1000 = 5000 к прогнозу
  assert.match((await a.page.textContent('#bRecon')).replace(/\s/g, ' '), /прогноз с остатком 40 000 ₸/);
});

crm('без себестоимости прибыль партии не считается', { batches: [batch('b1', { cost: 0 })], shipments: [ship('s1', { batchId: 'b1' })] }, async a => {
  const i = await info(a, 'b1');
  assert.equal(i.cost, null); assert.equal(i.profitActual, null);
});

crm('убыточная партия показывает минус', { batches: [batch('b1')], shipments: [ship('s1', { batchId: 'b1' })] }, async a => {
  await a.page.evaluate(() => { openBatch('b1'); });
  assert.equal(await a.tile('#bStats', 'Прибыль'), -50000);
});

crm('финансы за месяц: выручка по дате выдачи, налог, чистая прибыль, итог', {
  batches: [batch('feb', { date: '2026-02-20', totalWeight: 50 }), batch('mar', { totalWeight: 100 })],
  shipments: [
    issued('f', { batchId: 'feb', amount: 50000, date: '2026-02-20', issuedDate: '2026-02-28' }),
    issued('m1', { batchId: 'feb', amount: 20000, date: '2026-02-20', issuedDate: '2026-03-01' }), // пришла в феврале, выдана в марте
    issued('m2', { batchId: 'mar', amount: 80000, issuedDate: '2026-03-18', pays: [pay('A', 100)] }), // долг выручку не уменьшает
    ship('w', { batchId: 'mar', amount: 77000 }), // не выдана, не выручка
  ],
}, async a => {
  await a.tab('finance');
  const t = l => a.tile('#finKpi', l);
  assert.equal(await t('Выручка'), 100000);
  assert.equal(await t('Расходы'), 60000);
  assert.equal(await t('Налог'), 3000);
  assert.equal(await t('Чистая прибыль'), 37000);
  assert.equal(await t('Итого с начала'), 55500); // 150000 - 90000 - 4500
});

crm('финансы за неделю: неделя с понедельника по воскресенье', {
  shipments: [issued('sun', { amount: 1000, issuedDate: '2026-03-15' }), issued('mon', { amount: 2000, issuedDate: '2026-03-16' }), issued('wed', { amount: 4000, issuedDate: '2026-03-18' })],
}, async a => {
  await a.tab('finance');
  await a.click('#finSeg button[data-p]:not([data-p="month"])');
  assert.equal(await a.tile('#finKpi', 'Выручка'), 6000);
});

crm('смена налога пересчитывает чистую прибыль', { shipments: [issued('s1', { amount: 100000 })] }, async a => {
  await a.tab('finance');
  await a.page.fill('#taxRate', '10'); await a.page.locator('#taxRate').blur();
  assert.equal(await a.tile('#finKpi', 'Чистая прибыль'), 90000);
});

crm('собственник: сумма фиксируется при выдаче, новая себестоимость её не меняет', { clients: [owner], batches: [batch('b1')], shipments: [ship('o1', { clientId: 'AST1002', batchId: 'b1', amount: 0 })] }, async a => {
  await a.card('AST1002');
  await a.click('[data-issue="o1"]');
  assert.equal((await a.ship('o1')).amount, 6000);
  await a.page.evaluate(async () => { await putBatch({ ...batches[0], cost: 900 }); renderAll(); });
  assert.equal((await a.sums('AST1002')).doneSum, 6000);
});

crm('отметка «собственник» не меняет выручку за уже выданное', { batches: [batch('b1')], shipments: [ship('s1', { batchId: 'b1' })] }, async a => {
  await a.card('AST1001');
  await a.click('[data-issue="s1"]');
  assert.equal((await a.sums('AST1001')).doneSum, 10000);
  await a.click('#ctOwner'); await a.confirm();
  assert.equal((await a.sums('AST1001')).doneSum, 10000);
});

crm('снять и снова поставить отметку: искажённая раньше сумма выданного восстанавливается, невыданное по себестоимости', {
  clients: [owner], batches: [batch('b1')],
  // old выдана за 10000 до отметки «собственник», в прежней версии сумма не фиксировалась
  shipments: [issued('old', { clientId: 'AST1002', batchId: 'b1' }), ship('w', { clientId: 'AST1002', batchId: 'b1' })],
}, async a => {
  const sums = async () => { const s = await a.sums('AST1002'); return [s.doneSum, s.waitSum]; };
  await a.card('AST1002');
  assert.deepEqual(await sums(), [6000, 6000]);
  await a.click('#ctOwner'); await a.confirm();
  assert.deepEqual(await sums(), [10000, 10000]);
  await a.click('#ctOwner'); await a.confirm();
  assert.deepEqual(await sums(), [10000, 6000]);
});

crm('тариф: сумма новой посылки считается по индивидуальному тарифу, старые не пересчитываются', { clients: [client('AST1001', { tariff: 1200 })], shipments: [ship('s1')] }, async a => {
  await a.card('AST1001');
  await a.page.fill('#sWeight', '2.5');
  assert.equal(await a.page.inputValue('#sAmount'), '3000');
  await a.click('#shipForm button[type=submit], #shipForm button.primary');
  assert.deepEqual((await a.ships()).map(s => s.amount).sort((x, y) => x - y), [3000, 10000]);
});
