const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('../src/engine/store');
const { createApi } = require('../src/api');
const { nodeHost } = require('./node-host');
const { seal, unseal } = require('../src/engine/transfer');

// Ключ «цього комп’ютера» — у кожного свій
const boxOf = (pc) => ({ lock: (t) => `${pc}:${t}`, open: (t) => (String(t).startsWith(`${pc}:`) ? String(t).slice(pc.length + 1) : '') });

function pc(name, dir) {
  const store = new Store();
  store.data.settings.side = 'gov';
  Object.assign(store.data.settings.profiles.gov, { name: 'Ольга Перенос', passport: '7', position: 'kau' });
  const { host, sys } = nodeHost();
  const info = { documents: dir, userData: dir, temp: path.join(dir, `tmp-${name}`), version: '2.1.0', os: 'Windows' };
  const { actions } = createApi({ store, host, info, box: boxOf(name), notify: () => {}, changed: () => {}, request: async () => { throw new Error('offline'); } });
  return { store, actions, sys, host };
}

test('файл переносу: шифрується паролем, переносить дані й канали Discord на інший комп’ютер', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'femida-transfer-'));
  const a = pc('A', dir);
  a.store.insert('people', { name: 'Петро Свідок', passport: '55' });
  const hook = `https://discord.com/api/webhooks/${'1'.repeat(19)}/${'a'.repeat(68)}`;
  a.store.insert('targets', { side: 'gov', kind: 'webhook', name: 'Канал уряду', url: '', text: '', thread: '', types: [], on: true, secret: boxOf('A').lock(hook), author: '', avatar: '' });
  const file = path.join(dir, 'перенос.femida');
  a.sys.saves = [file];
  const r = await a.actions.backup({ sealed: true, password: 'корова123' });
  assert.ok(r && r.sealed, 'файл переносу збережено');
  const text = fs.readFileSync(r.file, 'utf8');
  assert.doesNotMatch(text, /Петро|Ольга|discord/, 'у файлі нічого не видно без пароля');

  const b = pc('B', dir);
  b.sys.opens = [r.file];
  const locked = await b.actions.restore();
  assert.deepEqual(locked, { locked: true });
  await assert.rejects(b.actions.restoreUnlock({ password: 'не той' }), /пароль/);
  // Невдалий пароль можна виправити, не обираючи файл знову
  assert.equal(await b.actions.restoreUnlock({ password: 'корова123' }), true);
  await assert.rejects(b.actions.restoreUnlock({ password: 'корова123' }), /оберіть/);
  assert.ok(b.store.list('people').some((p) => p.name === 'Петро Свідок'));
  const t = b.store.list('targets')[0];
  assert.equal(t.hook, undefined);
  assert.equal(boxOf('B').open(t.secret), hook, 'адресу каналу зашифровано ключем нового комп’ютера');
});

test('файл переносу: короткий пароль не приймається, звичайна копія без адрес каналів', async () => {
  await assert.rejects(seal({ v: 1 }, '123'), /щонайменше/);
  const sealed = JSON.parse(await seal({ v: 1, x: 'дані' }, 'достатньо'));
  assert.deepEqual(await unseal(sealed, 'достатньо'), { v: 1, x: 'дані' });
  sealed.data = Buffer.from('зіпсовано').toString('base64');
  await assert.rejects(unseal(sealed, 'достатньо'), /пошкоджено/);
});

test('файл переносу без пароля не стає тихо звичайною копією', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'femida-transfer-'));
  const a = pc('A', dir);
  a.sys.saves = [path.join(dir, 'x.femida')];
  await assert.rejects(a.actions.backup({ sealed: true, password: '' }), /щонайменше/);
  assert.equal(fs.existsSync(path.join(dir, 'x.femida')), false);
});
