const assert = require('node:assert/strict');
const { crm, useBrowser, client, ship, issued, batch, pay, TODAY } = require('./helper');
useBrowser();
const sumPays = s => s.pays.reduce((t, p) => t + p.a, 0);

crm('полная оплата закрывает долг и пишет дату и способ', { shipments: [ship('s1')] }, async a => {
  await a.card('AST1001');
  await a.click('[data-pay="s1"]');
  assert.equal(await a.page.inputValue('#pAmount'), '10000');
  await a.page.selectOption('#pMethod', 'kaspi');
  await a.click('#pYes');
  const s = await a.ship('s1');
  assert.equal(s.pays.length, 1);
  assert.deepEqual({ ...s.pays[0], p: 0 }, { p: 0, d: TODAY, a: 10000, m: 'kaspi' });
  assert.equal((await a.sums('AST1001')).dueSum, 0);
});

crm('частичная оплата идёт сначала на самую старую посылку', { shipments: [ship('new', { date: '2026-03-15', amount: 5000 }), ship('old', { date: '2026-03-01', amount: 7000 })] }, async a => {
  await a.card('AST1001');
  await a.click('#payAll'); await a.click('#payGo');
  await a.page.fill('#pAmount', '8000');
  await a.click('#pYes');
  assert.equal(sumPays(await a.ship('old')), 7000);
  assert.equal(sumPays(await a.ship('new')), 1000);
  assert.equal((await a.sums('AST1001')).dueSum, 4000);
});

crm('нельзя оплатить больше долга, ноль или минус', { shipments: [ship('s1')] }, async a => {
  await a.card('AST1001');
  await a.click('[data-pay="s1"]');
  for (const v of ['10001', '0', '-500']){
    await a.page.fill('#pAmount', v);
    await a.click('#pYes');
    assert.equal((await a.ship('s1')).pays, undefined, 'сумма ' + v);
  }
});

crm('двойное нажатие «оплатить» не создаёт вторую оплату', { shipments: [ship('s1')] }, async a => {
  await a.card('AST1001');
  await a.click('[data-pay="s1"]');
  await a.page.fill('#pAmount', '4000');
  await a.page.evaluate(() => { $('pYes').click(); $('pYes').click(); });
  assert.equal(sumPays(await a.ship('s1')), 4000);
});

crm('отмена оплаты возвращает долг по всем её посылкам, другую оплату не трогает',
  { shipments: [ship('s1', { pays: [pay('A', 3000), pay('B', 2000)] }), ship('s2', { pays: [pay('A', 10000)] })] }, async a => {
  await a.card('AST1001');
  assert.equal((await a.sums('AST1001')).dueSum, 5000);
  await a.click('[data-unpay="A"]'); await a.confirm();
  assert.deepEqual((await a.ship('s1')).pays.map(p => p.p), ['B']);
  assert.deepEqual((await a.ship('s2')).pays, []);
  assert.equal((await a.sums('AST1001')).dueSum, 18000);
});

crm('частичная выдача: деньги, вес и оплаты не теряются при делении', { shipments: [ship('s1', { parcels: 3, amount: 10000, pays: [pay('A', 5000)] })] }, async a => {
  await a.card('AST1001');
  await a.click('[data-issue="s1"]');
  await a.page.fill('#dlgInput', '1'); await a.click('#dlgYes');
  const all = await a.ships(), rest = all.find(s => s.id === 's1'), out = all.find(s => s.id !== 's1');
  assert.deepEqual([out.status, out.parcels, out.weight, out.amount, sumPays(out)], ['issued', 1, 3.33, 3333, 3333]);
  assert.deepEqual([rest.status, rest.parcels, rest.weight, rest.amount, sumPays(rest)], ['wait', 2, 6.67, 6667, 1667]);
  assert.equal((await a.sums('AST1001')).dueSum, 5000);
});

crm('плитка «Осталось оплатить» показывает долг', { shipments: [ship('s1', { pays: [pay('A', 2500)] }), issued('s2', { amount: 4000 })] }, async a => {
  await a.card('AST1001');
  assert.equal(await a.tile('#cStats', 'Осталось оплатить'), 11500);
});

const backup = shipments => ({ app: 'cargo-crm', v: 1, saved: TODAY, rate: 1000, taxRate: 3, clients: [client('AST1001')], batches: [], shipments });
const loadCopy = (a, d) => a.page.setInputFiles('#bkFile', { name: 'copy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(d)) });

crm('копия возвращает удалённую посылку вместе с оплатой', { shipments: [ship('s1')] }, async a => {
  await loadCopy(a, backup([ship('s1'), ship('s2', { pays: [pay('A', 6000)] })]));
  await a.confirm();
  assert.equal(sumPays(await a.ship('s2')), 6000);
});

crm('копия замечает, что сумма оплаты отличается', { shipments: [ship('s1', { pays: [pay('A', 1000)] })] }, async a => {
  await loadCopy(a, backup([ship('s1', { pays: [pay('A', 9000)] })]));
  await a.page.locator('#dlg').waitFor();
  assert.match(await a.page.textContent('#dlgText'), /Отличающихся от текущих: 1/);
  await a.confirm(); await a.click('#dlgYes'); // «Перезаписать»
  assert.equal(sumPays(await a.ship('s1')), 9000);
});

crm('порядок полей в копии не считается отличием', { shipments: [ship('s1', { pays: [pay('A', 1000)] })] }, async a => {
  await loadCopy(a, backup([ship('s1', { pays: [{ m: 'cash', a: 1000, d: '2026-03-12', p: 'A' }] })]));
  await a.page.locator('#dlg').waitFor();
  assert.match(await a.page.textContent('#dlgText'), /ничего нового/);
});

crm('партию без оплат и выдач удалить можно', { batches: [batch('b1')], shipments: [ship('s1', { batchId: 'b1', pays: [] })] }, async a => {
  await a.page.evaluate(() => { openBatch('b1'); $('beDel').click(); });
  await a.confirm();
  assert.deepEqual(await a.ships(), []);
});

crm('партию с предоплаченными посылками удалить нельзя', { batches: [batch('b1')], shipments: [ship('s1', { batchId: 'b1', pays: [pay('A', 5000)] })] }, async a => {
  await a.page.evaluate(() => { openBatch('b1'); });
  await a.page.evaluate(() => { $('beDel').click(); });
  await a.page.locator('#dlg').waitFor();
  assert.match((await a.page.textContent('#dlgText')).replace(/\s/g, ' '), /принято оплат на 5 000 ₸/);
  await a.click('#dlgYes');
  assert.ok(await a.ship('s1'));
  assert.equal(await a.page.evaluate(() => batches.length), 1);
});
