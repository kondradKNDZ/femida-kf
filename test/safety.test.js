// 2.3: кошик, автоматичні копії, суми, назви файлів, люди, яких прибрали з довідника
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { NOW } = require('./samples');
const { Store } = require('../src/engine/store');
const { createApi } = require('../src/api');
const { amount } = require('../src/engine/util');
const { KEEP } = require('../src/snapshots');
const { nodeHost, box } = require('./node-host');

const DAY = 864e5;
let clock = NOW;
Date.now = () => clock;

function setup({ side = 'gov', position = 'pm', dir = fs.mkdtempSync(path.join(os.tmpdir(), 'femida-safety-')) } = {}) {
  const file = path.join(dir, 'femida.json');
  const store = new Store(file);
  if (!store.data.settings.side) {
    store.data.settings.side = side;
    Object.assign(store.data.settings.profiles[side], { name: 'Ольга Чернетка', passport: '109', position });
  }
  const { host, sys } = nodeHost();
  host.render = async () => [Buffer.from('png').toString('base64')];
  const info = { documents: dir, userData: dir, temp: path.join(dir, 'tmp'), version: '2.3.0', os: 'Windows' };
  const { actions, snapshots } = createApi({ store, host, info, box, notify: () => {}, changed: () => {}, request: async () => { throw new Error('offline'); } });
  const sign = (type, input, options = {}) => { clock += 60000; return actions.view(actions.sign({ type, input, options, force: true })); };
  return { store, actions, snapshots, sign, sys, host, dir, file };
}
const order = (n) => ({ kind: 'НАК', title: `Про справу ${n}`, body: 'Текст', text: 'Текст', points: 'Текст' });
const free = (a, n = 1, options) => a.sign('free', order(n), options);

test('суми: як пишуть люди', () => {
  const cases = { '2 500 000': 2500000, '2.500.000': 2500000, '2,500,000': 2500000, '2.500': 2500, '1000,50': 1000.5, '1,234.56': 1234.56, '1.234,5': 1234.5, '$5 000': 5000, '5 000 грн': 5000, '-5': -5, 0: 0, '0.5': 0.5 };
  for (const [raw, want] of Object.entries(cases)) assert.equal(amount(raw), want, raw);
  for (const raw of ['', 'abc', '10-20', '1.000.50', '12,3456', '1.23.456']) assert.equal(amount(raw), null, raw);
  assert.equal(amount(1000.25), 1000.25);
});

test('кошик: документ повертається в журнал, у справу й у рахунок номерів', () => {
  const a = setup({ side: 'court', position: 'judge' });
  const kase = a.actions.saveCase({ kind: 'civil', court: 'first', title: 'Про борг', plaintiffName: 'Петро', defendantName: 'Іван' });
  const d = a.sign('sud', { kind: 'civil', case: kase.id, decision: 'yes', descr: 'а', motive: 'б' });
  const next = () => a.actions.state().numbering.find((x) => x.label === d.label).next;
  const after = next();
  const { trash } = a.actions.removeDoc({ id: d.id });
  assert.deepEqual([a.store.list('docs').length, a.store.get('cases', kase.id).docs.length], [0, 0]);
  assert.notEqual(next(), after);
  // Кошик переживає перезапуск
  assert.equal(new Store(a.file).list('trash').length, 1);
  assert.equal(a.actions.restoreTrash({ id: trash }).id, d.id);
  assert.deepEqual([a.store.list('docs').length, a.store.get('cases', kase.id).docs, next(), a.actions.trash().length], [1, [d.id], after, 0]);
  assert.throws(() => a.actions.restoreTrash({ id: trash }), /вже немає/);
});

test('кошик: зайнятий номер, інший орган, 30 днів, очищення', () => {
  const a = setup();
  const d = free(a);
  const { trash } = a.actions.removeDoc({ id: d.id });
  assert.equal(free(a, 2).regNo, d.regNo);
  // В іншому органі цього документа не видно й не повернути, а його очищення чужого не чіпає
  a.actions.saveProfile({ side: 'udo', name: 'Тарас', passport: '1', position: 'udo_head' });
  assert.equal(a.actions.trash().length, 0);
  a.actions.emptyTrash();
  assert.throws(() => a.actions.restoreTrash({ id: trash }), /вже немає/);
  a.actions.setSide({ side: 'gov' });
  assert.match(a.actions.restoreTrash({ id: trash }).warn, /інший документ/);
  const p = a.actions.savePerson({ name: 'Петро Новак', passport: '5', position: 'other', title: 'Водій' });
  a.actions.removeRow({ list: 'people', id: p.id });
  assert.equal(a.actions.trash()[0].name, 'Петро Новак');
  clock += 31 * DAY;
  assert.equal(a.actions.trash().length, 0);
  a.actions.removeDoc({ id: d.id });
  assert.equal(a.store.list('trash').length, 1, 'застаріле прибрано');
  assert.equal(a.actions.emptyTrash().count, 1);
  assert.equal(a.actions.trash().length, 0);
});

test('людина, яку прибрали з довідника, лишається в кадрах і прихована в зразках', () => {
  const a = setup();
  const p = a.actions.savePerson({ name: 'Петро Новак', passport: '555', position: 'other', title: 'Радник' });
  a.sign('ukz_appoint', { person: p.id, position: 'vpm', action: 'appoint' });
  const before = a.actions.registry().people;
  const { trash } = a.actions.removeRow({ list: 'people', id: p.id });
  const [r] = a.actions.registry().people;
  assert.deepEqual([r.name, r.passport, r.position, r.state], [before[0].name, '555', before[0].position, 'serving']);
  const doc = a.sign('raport', { kind: 'note', subject: 'Про Петра Новака', text: 'Прошу Петра Новака', to: 'me:gov' });
  assert.match(doc.body.join(' '), /Новак/);
  assert.doesNotMatch(JSON.stringify(a.actions.shareStart({ id: doc.id })), /Новак/);
  a.actions.restoreTrash({ id: trash });
  assert.deepEqual(a.actions.registry().people.map((x) => x.key), [`id:${p.id}`]);
});

test('файли документів з однаковим номером не затирають один одного', async () => {
  const a = setup();
  const one = free(a, 1, { regNo: 'НАК-001' });
  const f1 = (await a.actions.savePng({ id: one.id })).file;
  assert.equal(path.basename(f1), 'НАК-001.png');
  const two = free(a, 2, { regNo: 'НАК-001' });
  const f2 = (await a.actions.savePng({ id: two.id })).file;
  clock += 400 * DAY;
  const three = free(a, 3, { regNo: 'нак-001' });
  const f3 = (await a.actions.savePng({ id: three.id })).file;
  assert.equal(new Set([f1, f2, f3].map((x) => x.toLowerCase())).size, 3);
  assert.equal((await a.actions.savePng({ id: three.id })).file, f3, 'той самий документ — той самий файл');
  const long = 'Н'.repeat(40);
  const [x, y] = [free(a, 4, { regNo: long }), free(a, 5, { regNo: long })];
  assert.notEqual((await a.actions.savePng({ id: x.id })).file, (await a.actions.savePng({ id: y.id })).file);
});

test('щоденна копія: раз на день, без змін не дублюється, старі прибираються', async () => {
  const a = setup();
  const files = () => fs.readdirSync(path.join(a.dir, 'backups')).filter((f) => f !== 'index.json').length;
  free(a);
  await Promise.all([a.snapshots.daily(), a.snapshots.daily()]);
  assert.equal((await a.actions.snapshots()).length, 1);
  clock += DAY;
  await a.snapshots.daily();
  assert.equal((await a.actions.snapshots()).length, 1, 'нічого не змінилося');
  for (let i = 0; i < 14; i += 1) { clock += DAY; free(a, i); await a.snapshots.daily(); }
  const list = await a.actions.snapshots();
  assert.deepEqual([list.length, files()], [KEEP.daily, KEEP.daily]);
  assert.equal(list[0].docs, 15);
});

test('порожні дані не копіюються', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'femida-empty-'));
  const { host } = nodeHost();
  const { snapshots } = createApi({ store: new Store(path.join(dir, 'femida.json')), host, info: { documents: dir, userData: dir, temp: path.join(dir, 't'), version: '1', os: 'w' }, box, notify: () => {}, changed: () => {}, request: async () => {} });
  await snapshots.daily();
  assert.equal(fs.existsSync(path.join(dir, 'backups')), false);
});

test('відновлення: теперішні дані спершу копіюються, чужий файл нічого не змінює', async () => {
  const a = setup();
  const url = `data:image/png;base64,${Buffer.from('підпис').toString('base64')}`;
  a.actions.saveProfileImage({ side: 'gov', kind: 'signature', image: url });
  a.store.insert('targets', { side: 'gov', kind: 'webhook', name: 'Канал', types: [], secret: 'xсекрет' });
  free(a); free(a, 2);
  const file = path.join(a.dir, 'чужа.json');
  fs.writeFileSync(file, '{"hello":1}');
  a.sys.opens = [file];
  await assert.rejects(a.actions.restore(), /не файл даних/);
  assert.deepEqual([a.store.list('docs').length, (await a.actions.snapshots()).length], [2, 0]);

  fs.writeFileSync(file, JSON.stringify(new Store().data));
  a.sys.opens = [file];
  assert.equal(await a.actions.restore(), true);
  assert.equal(a.store.list('docs').length, 0);
  assert.equal(JSON.parse(fs.readFileSync(`${a.file}.bak`, 'utf8')).docs.length, 2, 'попередня версія лишилася і в .bak');
  const [snap] = await a.actions.snapshots();
  assert.deepEqual([snap.kind, snap.docs], ['before', 2]);
  // Відновлена копія повертає все: документи, підпис і канали
  await a.actions.restoreSnapshot({ id: snap.id });
  assert.equal(a.store.list('docs').length, 2);
  assert.equal(a.store.image(a.store.data.settings.profiles.gov.signature), url);
  assert.equal(a.store.list('targets')[0].secret, 'xсекрет');
  assert.equal(new Store(a.file).list('docs').length, 2);
});

test('не вдалося зберегти теперішні дані — відновлення не починається', async () => {
  const a = setup();
  free(a);
  const file = path.join(a.dir, 'порожня.json');
  fs.writeFileSync(file, JSON.stringify(new Store().data));
  a.sys.opens = [file];
  const { write } = a.host;
  a.host.write = async () => { throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); };
  await assert.rejects(a.actions.restore(), /ENOSPC/);
  assert.equal(a.store.list('docs').length, 1);
  a.host.write = write;
});

test('пошкоджений файл даних: стан видно, а копія повертає роботу', async () => {
  const a = setup();
  free(a);
  await a.snapshots.daily();
  assert.equal(a.actions.state().health, '');
  free(a, 2);
  fs.writeFileSync(a.file, '{');
  assert.equal(new Store(a.file).health, 'bak');
  fs.writeFileSync(`${a.file}.bak`, '{');
  const b = setup({ dir: a.dir });
  assert.equal(b.actions.state().health, 'broken');
  const [snap] = await b.actions.snapshots();
  await b.actions.restoreSnapshot({ id: snap.id });
  assert.deepEqual([b.store.list('docs').length, b.actions.state().health], [1, '']);
});

test('об’єднання людей оновлює й документи в кошику', () => {
  const a = setup();
  const [x, y] = ['Петро Новак', 'Петро Новак'].map((name) => a.actions.savePerson({ name, passport: '7', position: 'other', title: 'Радник' }));
  const d = a.sign('ukz_appoint', { person: y.id, position: 'vpm', action: 'appoint' });
  const { trash } = a.actions.removeDoc({ id: d.id });
  a.actions.mergePeople({ keep: x.id, drop: y.id });
  a.actions.restoreTrash({ id: trash });
  assert.equal(a.actions.view({ id: d.id }).fields.person, x.id);
});
