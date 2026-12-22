const assert = require('node:assert/strict');
const { crm, useBrowser, client, ship } = require('./helper');
useBrowser();

const cloudState = a => a.page.evaluate(() => ({ clients: [...cloud.cols.clients.keys()].sort(), ships: [...cloud.cols.shipments.values()].map(s => (s.clientId || s.guest) + ' ' + s.weight).sort() }));
const save = a => a.click('#saveBtn');
const idle = a => a.page.waitForFunction(() => !busy && !$('saveBtn').disabled);
const closeAlert = async a => { await a.page.getByText('Не удалось синхронизировать').waitFor(); await a.click('#dlgYes'); };

const TWO = { clients: [client('AST1001'), client('AST1002')], shipments: [ship('s1', { weight: 1 }), ship('s2', { weight: 2 }), ship('s3', { weight: 3 })] };

crm('смена кода: после обрыва связи повтор дописывает перенос посылок', TWO, async a => {
  await a.page.evaluate(() => { startEdit('AST1001'); cloud.failAt = 2; });
  await a.page.fill('#code', 'AST1050');
  await save(a); await closeAlert(a); await idle(a);
  assert.deepEqual((await cloudState(a)).ships, ['AST1001 2', 'AST1001 3', 'AST1050 1']);
  await save(a); await idle(a);
  assert.deepEqual(await cloudState(a), { clients: ['AST1002', 'AST1050'], ships: ['AST1050 1', 'AST1050 2', 'AST1050 3'] });
}, { cloud: true });

crm('смена кода на чужой занятый код запрещена', TWO, async a => {
  await a.page.evaluate(() => { startEdit('AST1001'); });
  await a.page.fill('#code', 'AST1002');
  assert.match(await a.page.textContent('#codeMsg'), /Код занят/);
  await a.click('#saveBtn');
  assert.deepEqual((await cloudState(a)).clients, ['AST1001', 'AST1002']);
}, { cloud: true });

const GUEST = { shipments: [ship('g1', { clientId: '', guest: 'Рая', weight: 1 }), ship('g2', { clientId: '', guest: 'Рая', weight: 2 })] };
crm('новый код для гостя: после обрыва связи повтор переносит остальные посылки', GUEST, async a => {
  await a.page.evaluate(() => { assignKey = guestGroups()[0].key; $('code').value = 'AST1009'; $('name').value = 'Рая'; cloud.failAt = 2; });
  await save(a); await closeAlert(a); await idle(a);
  assert.deepEqual((await cloudState(a)).ships, ['AST1009 1', 'Рая 2']);
  await save(a); await idle(a);
  assert.deepEqual(await cloudState(a), { clients: ['AST1001', 'AST1009'], ships: ['AST1009 1', 'AST1009 2'] });
}, { cloud: true });

for (const tz of ['America/New_York', 'Asia/Tokyo'])
  crm('сегодня считается по времени Казахстана, устройство: ' + tz, {}, async a => {
    assert.equal(await a.page.evaluate(() => today()), '2026-03-19');
  }, { tz, now: '2026-03-19T00:30:00+05:00' });
