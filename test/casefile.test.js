// Кейс-файли: картка, матеріали, один PDF з описом і наскрізними аркушами
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PDFDocument } = require('pdf-lib');
const { Store } = require('../src/engine/store');
const { createApi } = require('../src/api');
const { nodeHost, box } = require('./node-host');

const JPG = `data:image/jpeg;base64,${Buffer.from('скріншот').toString('base64')}`;
const blankPdf = async (n, w = 595) => { const p = await PDFDocument.create(); for (let i = 0; i < n; i += 1) p.addPage([w, 842]); return Buffer.from(await p.save()); };

function setup({ side = 'ogp', position = 'gp', coverPages = () => 1, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'femida-kf-')) } = {}) {
  const store = new Store(path.join(dir, 'femida.json'));
  if (!store.data.settings.side) { store.data.settings.side = side; Object.assign(store.data.settings.profiles[side], { name: 'Юрій Макет', passport: '9', position }); }
  const { host, sys } = nodeHost();
  const drawn = [];
  // Довжина бланка: титул — coverPages, фото — по аркушу, документ — 2
  host.render = async (kind, d) => { drawn.push(d); return [(await blankPdf(d.type === 'kf' ? coverPages(d) : d.type === 'kfphoto' ? d.photos.length : 2)).toString('base64')]; };
  host.openPath = async (p) => { sys.opened.push(p); return ''; };
  host.clipFiles = async (f) => { sys.files = f; return true; };
  const info = { documents: dir, userData: dir, temp: path.join(dir, 'tmp'), version: '2.3.0', os: 'Windows' };
  const { actions, snapshots } = createApi({ store, host, info, box, notify: () => {}, changed: () => {}, request: async () => { throw new Error('offline'); } });
  const doc = (text, options) => actions.sign({ type: 'prp', input: { org: 'НПУ', text }, options, force: true }).id;
  return { store, actions, snapshots, sys, dir, drawn, doc };
}

test('зі справи: номер, назва й документи; повторно відкривається той самий; нові документи видно', () => {
  const a = setup();
  const c = a.actions.savePcase({ no: 'КФ-77', title: 'Напад на банк', from: 'СБУ', materials: 'Обставини' });
  const d = a.doc('а', { pcase: c.id });
  const { id } = a.actions.createKf({ from: { list: 'pcases', id: c.id } });
  const k = a.actions.kf({ id });
  assert.deepEqual([k.no, k.title, k.agency, k.story, k.items.map((x) => x.doc), k.fresh], ['КФ-77', 'Напад на банк', 'СБУ', 'Обставини', [d], []]);
  assert.equal(a.actions.createKf({ from: { list: 'pcases', id: c.id } }).id, id);
  const later = a.doc('б', { pcase: c.id });
  assert.deepEqual(a.actions.kf({ id }).fresh, [later]);
  assert.equal(a.actions.addKfDocs({ id, docs: [later, d] }).added, 1);
  // Без справи — власна нумерація
  assert.equal(a.actions.kf({ id: a.actions.createKf({}).id }).no, 'КФ-001');
  assert.equal(a.actions.kf({ id: a.actions.createKf({}).id }).no, 'КФ-002');
});

test('картка: зайнятий чи порожній номер не губить решту змін', () => {
  const a = setup();
  a.actions.createKf({});
  const { id } = a.actions.createKf({});
  const save = (x) => a.actions.saveKf({ id, title: 'Т', suspects: [{ name: 'Іван Злий', passport: '5' }, { name: '' }], articles: 'ст. 1', story: '', proof: '', ...x });
  assert.match(save({ no: 'кф-001' }).warn, /уже є/);
  assert.match(save({ no: ' ', title: 'Нова' }).warn, /порожнім/);
  const k = a.actions.kf({ id });
  assert.deepEqual([k.no, k.title, k.suspects.length], ['КФ-002', 'Нова', 1]);
  assert.match(k.sheet.body.join('\n'), /Іван Злий.*паспорт № 5/);
  assert.equal(save({ no: '№ 12/А' }).warn, '');
  assert.equal(a.actions.kf({ id }).no, '12/А');
});

test('один PDF: порядок, наскрізні аркуші в описі, довгий титул, закладки', async () => {
  const a = setup({ coverPages: () => 3 });
  const [d1, d2] = [a.doc('а'), a.doc('б')];
  const { id } = a.actions.createKf({ docs: [d1, d2] });
  a.actions.saveKf({ id, no: 'КФ-001', title: 'Справа' });
  await a.actions.addKfFile({ id, name: 'Камера', data: JPG });
  await a.actions.addKfFile({ id, name: 'Експертиза', data: `data:application/pdf;base64,${(await blankPdf(4, 400)).toString('base64')}` });
  let { items } = a.actions.kf({ id });
  assert.deepEqual(items.map((x) => [x.kind, x.title ?? x.name, x.pages]).slice(2), [['image', 'Камера', undefined], ['pdf', 'Експертиза', 4]]);
  // Експертиза — першою, підпис зображення змінено
  a.actions.arrangeKf({ id, items: [items[3], items[0], { ...items[2], name: 'Запис із камери' }, items[1]] });
  const r = await a.actions.makeKf({ id });
  assert.equal(r.pages, 3 + 4 + 2 + 1 + 2);
  assert.equal(path.basename(r.file), 'Кейс-файл КФ-001.pdf');
  const pdf = await PDFDocument.load(fs.readFileSync(r.file));
  assert.deepEqual(pdf.getPages().map((p) => p.getWidth()), [595, 595, 595, 400, 400, 400, 400, 595, 595, 595, 595, 595]);
  assert.match(pdf.getTitle(), /КФ-001\. Справа/);
  const cover = a.drawn.filter((x) => x.type === 'kf').at(-1).body.join('\n');
  assert.match(cover, /1\. Експертиза \(PDF\) — арк\. 4–7\.\n2\. ПРП-001.* — арк\. 8–9\.\n3\. Запис із камери \(зображення\) — арк\. 10\.\n4\. ПРП-002.* — арк\. 11–12\.\nУсього матеріалів: 4, аркушів разом із титулом: 12\./);
  await a.actions.copyKf({ id });
  assert.deepEqual(a.sys.files, [r.file]);
  assert.ok(a.actions.state().kfs[0].made.at >= a.actions.state().kfs[0].updatedAt);
});

test('понад вісім зображень: кожне на своєму аркуші', async () => {
  const a = setup();
  const { id } = a.actions.createKf({});
  a.actions.saveKf({ id, no: 'КФ-001', title: 'Фото' });
  for (let i = 0; i < 19; i += 1) await a.actions.addKfFile({ id, name: `Фото ${i}`, data: JPG });
  assert.equal((await a.actions.makeKf({ id })).pages, 20);
  assert.deepEqual(a.drawn.filter((x) => x.type === 'kfphoto').flatMap((x) => x.photos.map((p) => p.n)).sort((x, y) => x - y), Array.from({ length: 19 }, (_, i) => i + 1));
});

test('чого бракує, пояснюється; пошкоджений PDF не додається', async () => {
  const a = setup();
  const d = a.doc('а');
  const { id } = a.actions.createKf({});
  await assert.rejects(a.actions.makeKf({ id }), /назву/);
  a.actions.saveKf({ id, no: 'КФ-001', title: 'Т' });
  await assert.rejects(a.actions.makeKf({ id }), /хоча б один/);
  await assert.rejects(a.actions.addKfFile({ id, name: 'x', data: `data:application/pdf;base64,${Buffer.from('не pdf').toString('base64')}` }), /пошкоджено/);
  await assert.rejects(a.actions.addKfFile({ id, name: 'x', data: 'data:text/html;base64,AAAA' }), /PNG/);
  a.actions.addKfDocs({ id, docs: [d] });
  const { trash } = a.actions.removeDoc({ id: d });
  assert.equal(a.actions.kf({ id }).items[0].missing, true);
  await assert.rejects(a.actions.makeKf({ id }), /Поверніть його з кошика/);
  a.actions.restoreTrash({ id: trash });
  assert.equal((await a.actions.makeKf({ id })).pages, 3);
});

test('перезапуск, кошик, копії й перенос зберігають матеріали', async () => {
  const a = setup();
  const { id } = a.actions.createKf({});
  await a.actions.addKfFile({ id, name: 'Камера', data: JPG });
  const pdf = `data:application/pdf;base64,${(await blankPdf(1)).toString('base64')}`;
  await a.actions.addKfFile({ id, name: 'Висновок', data: pdf });
  const [img, file] = a.actions.kf({ id }).items.map((x) => x.asset);
  assert.ok(fs.existsSync(path.join(a.dir, 'assets', `${file}.pdf`)));
  const again = new Store(path.join(a.dir, 'femida.json'));
  assert.deepEqual([again.image(img), again.image(file)], [JPG, pdf]);
  // Щоденна копія не дублює важкі матеріали, але відновлюється з ними
  await a.snapshots.daily();
  const [snap] = await a.actions.snapshots();
  const text = fs.readFileSync(path.join(a.dir, 'backups', fs.readdirSync(path.join(a.dir, 'backups')).find((f) => f !== 'index.json')), 'utf8');
  assert.ok(!text.includes(pdf));
  const { trash } = a.actions.removeRow({ list: 'kfs', id });
  assert.equal(a.actions.state().kfs.length, 0);
  a.actions.restoreTrash({ id: trash });
  a.actions.removeRow({ list: 'kfs', id });
  a.actions.emptyTrash();
  assert.deepEqual(a.store.data.assets, {}, 'непотрібне не йде в копії');
  await a.actions.restoreSnapshot({ id: snap.id });
  assert.equal(a.actions.kf({ id }).items.length, 2);
  assert.deepEqual([a.store.image(img), a.store.image(file)], [JPG, pdf]);
  // Файл резервної копії — з матеріалами всередині
  const out = path.join(a.dir, 'копія.json');
  a.sys.saves = [out];
  await a.actions.backup();
  const b = setup({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'femida-kf2-')) });
  b.sys.opens = [out];
  await b.actions.restore();
  assert.equal(b.store.image(b.actions.kf({ id }).items[1].asset), pdf);
});

test('однаковий номер у різних органах — різні файли; імена підозрюваних приховано в зразках', async () => {
  const a = setup();
  const d = a.doc('Затримано Івана Злісного');
  const one = a.actions.createKf({ docs: [d] });
  a.actions.saveKf({ id: one.id, no: 'КФ-001', title: 'Т', suspects: [{ name: 'Іван Злісний', passport: '5' }] });
  assert.doesNotMatch(JSON.stringify(a.actions.shareStart({ id: d })), /Злісн/);
  const f1 = (await a.actions.makeKf({ id: one.id })).file;
  a.actions.saveProfile({ side: 'udo', name: 'Тарас', passport: '1', position: 'udo_head' });
  assert.equal(a.actions.state().kfs.length, 0);
  const two = a.actions.createKf({ docs: [d] });
  a.actions.saveKf({ id: two.id, no: 'КФ-001', title: 'Т' });
  assert.notEqual((await a.actions.makeKf({ id: two.id })).file, f1);
  assert.throws(() => a.actions.kf({ id: one.id }), /не знайдено/);
});
