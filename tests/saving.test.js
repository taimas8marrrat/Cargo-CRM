const assert = require('node:assert/strict');
const { crm, useBrowser, client, ship, issued, batch, pay } = require('./helper');
useBrowser();

const seed = { clients: [client('AST1001'), client('AST1002')], batches: [batch('b1')] };
const cloudShips = a => a.page.evaluate(() => [...cloud.cols.shipments.values()].map(s => (s.clientId || s.guest) + ' ' + s.weight).sort());
const fillRows = async (a, rows) => {
  await a.page.evaluate(() => { if (openBatchId !== 'b1') openBatch('b1'); });
  for (let i = 0; i < rows.length; i++){
    const tr = a.page.locator('#qBody tr').nth(i);
    await tr.locator('[data-f=who]').fill(rows[i][0]);
    await tr.locator('[data-f=w]').fill(String(rows[i][1]));
  }
};
const ROWS = [['AST1001', 10], ['AST1002', 20], ['Гость', 5]], SAVED = ['AST1001 10', 'AST1002 20', 'Гость 5'];

crm('«Сохранить все»: одно нажатие сохраняет весь список', seed, async a => {
  await fillRows(a, ROWS);
  await a.click('#qSave');
  assert.equal((await a.ships()).length, 3);
  assert.equal(await a.page.textContent('#bsMsg'), 'Добавлено посылок: 3');
});

crm('«Сохранить все»: повторное нажатие при медленной связи не создаёт дублей', seed, async a => {
  await fillRows(a, ROWS);
  await a.page.evaluate(() => { cloud.hold = true; $('qSave').click(); });
  await a.page.clock.fastForward(5000); // защита по времени уже прошла
  await a.page.evaluate(() => { $('qSave').click(); });
  await a.page.evaluate(() => { cloud.release(); });
  await a.page.getByText('Добавлено посылок: 3').waitFor();
  assert.deepEqual(await cloudShips(a), SAVED);
  // кнопка снова работает для следующего списка
  await fillRows(a, [['AST1001', 7]]);
  await a.click('#qSave');
  await a.page.getByText('Добавлено посылок: 1').waitFor();
  assert.equal((await cloudShips(a)).length, 4);
}, { cloud: true });

crm('«Сохранить все»: после обрыва связи повтор дописывает список без дублей', seed, async a => {
  await fillRows(a, ROWS);
  await a.page.evaluate(() => { cloud.failAt = 2; }); // первая записалась, вторая нет
  await a.click('#qSave');
  await a.page.locator('#dlg').waitFor(); await a.click('#dlgYes');
  assert.equal((await cloudShips(a)).length, 1);
  assert.match(await a.page.textContent('#bsMsg'), /Сохранено 1 из 3/);
  // в списке остались только две несохранённые строки
  assert.equal(await a.page.evaluate(() => qFilled().map(r => r.code || r.g).join()), 'AST1002,Гость');
  await a.click('#qSave');
  await a.page.getByText('Добавлено посылок: 2').waitFor();
  assert.deepEqual(await cloudShips(a), SAVED);
}, { cloud: true });

crm('посылка в карточке клиента: повтор при медленной связи не создаёт дубль', seed, async a => {
  await a.card('AST1001');
  await a.page.fill('#sWeight', '3');
  const send = () => a.page.evaluate(() => { document.querySelector('#shipForm button.primary').click(); });
  await a.page.evaluate(() => { cloud.hold = true; });
  await send(); await a.page.clock.fastForward(5000); await send();
  await a.page.evaluate(() => { cloud.release(); });
  await a.page.getByText('Посылка добавлена').waitFor();
  assert.deepEqual(await cloudShips(a), ['AST1001 3']);
}, { cloud: true });

crm('новая партия: повтор при медленной связи не создаёт дубль', { clients: [client('AST1001')] }, async a => {
  await a.tab('batches');
  await a.page.evaluate(() => { $('nbDate').value = '2026-03-18'; $('nbNumber').value = '12'; $('nbWeight').value = '100'; cloud.hold = true; });
  const send = () => a.page.evaluate(() => { document.querySelector('#batchForm button.primary').click(); });
  await send(); await a.page.clock.fastForward(5000); await send();
  await a.page.evaluate(() => { cloud.release(); });
  await a.page.waitForFunction(() => batches.length > 0 && !busy);
  assert.equal(await a.page.evaluate(() => batches.length), 1);
}, { cloud: true });

const text = async a => { await a.page.locator('#dlg').waitFor(); return (await a.page.textContent('#dlgText')).replace(/\s/g, ' '); };
const PAID = { ...seed, shipments: [ship('s1', { batchId: 'b1', pays: [pay('A', 4000)] }), issued('s2', { pays: [pay('B', 1500)] }), ship('s3', { clientId: 'AST1002', batchId: 'b1' })] };

crm('удаление посылки из карточки предупреждает о принятой оплате', PAID, async a => {
  await a.card('AST1001');
  await a.click('[data-sdel="s1"]');
  assert.match(await text(a), /принято оплат на 4 000 ₸/);
  await a.click('#dlgNo');
  assert.ok(await a.ship('s1'));
});

crm('удаление посылки из партии предупреждает о принятой оплате, без оплаты лишнего не пишет', PAID, async a => {
  await a.page.evaluate(() => { openBatch('b1'); });
  await a.click('[data-bdel="s1"]');
  assert.match(await text(a), /принято оплат на 4 000 ₸/);
  await a.click('#dlgNo');
  await a.click('[data-bdel="s3"]');
  assert.doesNotMatch(await text(a), /оплат/);
  await a.confirm();
  assert.equal(await a.ship('s3'), undefined);
});

crm('удаление клиента предупреждает о сумме всех его оплат', PAID, async a => {
  await a.page.evaluate(() => { del('AST1001'); });
  assert.match(await text(a), /принято оплат на 5 500 ₸/);
  await a.confirm();
  assert.deepEqual((await a.ships()).map(s => s.id), ['s3']);
});
