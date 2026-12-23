const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { NOW, people } = require('./samples');
const { Store } = require('../src/engine/store');
const { Court } = require('../src/engine/court');
const { Docs } = require('../src/engine/docs');
const { buildRegistry, stateText } = require('../src/engine/registry');
const { toCsv, cell, KEEP } = require('../src/engine/csv');

// Час іде вперед: кожен документ підписано пізніше за попередній
const H = 3600e3;
let clock = NOW;
Date.now = () => clock;
const later = (h = 1) => { clock += h * H; };

// Electron у звичайному Node: лише те, що api.js бере під час створення
const { createApi } = require('../src/api');
const { nodeHost, box } = require('./node-host');

function setup(position = 'kau') {
  const store = new Store();
  store.data.settings.side = 'gov';
  Object.assign(store.data.settings.profiles.gov, { name: 'Ольга Чернетка', passport: '109', position, ministry: null });
  store.data.people = structuredClone(people);
  const docs = new Docs(store, new Court(store));
  const sign = (type, input) => { later(); return docs.sign({ type, input, force: true }); };
  const registry = (at = Date.now()) => buildRegistry({ docs: store.list('docs').filter((d) => d.side === 'gov'), people: store.list('people'), me: (s) => store.data.settings.profiles[s], at });
  return { store, docs, sign, registry };
}

const petro = { name: 'Петро Новак', passport: '201' };
const anna = { name: 'Ганна Сторонь', passport: '301' };

test('історія людини: прийняття, догани, зняття, відсторонення; анульоване не враховується', () => {
  const { docs, sign, registry } = setup();
  const hire = sign('hr_hire', { person: petro, to: 'trainee' });
  // Ім’я без паспорта й зайві пробіли — та сама людина
  const r1 = sign('hr_reprimand', { person: { name: '  петро   Новак ' }, from: 'trainee', kind: 'written', had: 0, violation: 'Запізнення на шикування' });
  const r2 = sign('hr_reprimand', { person: petro, from: 'trainee', kind: 'written', had: 0, violation: 'Неналежний вигляд' });
  sign('hr_lift', { action: 'lift', person: petro, kind: 'written', repNo: r1.regNo });
  const wrong = sign('hr_reprimand', { person: petro, from: 'trainee', kind: 'strict', had: 1, violation: 'Помилка' });
  later();
  docs.annul(wrong.id, 'Оголошено помилково');
  sign('hr_suspend', { person: petro, from: 'trainee', hours: 24, ground: 'Службова перевірка' });

  const { rows, persons } = registry();
  assert.equal(rows.length, 1);
  const p = persons.get('pp:201');
  assert.equal(p.name, 'Петро Новак');
  assert.deepEqual(p.history.map((h) => h.kind), ['hire', 'reprimand', 'reprimand', 'lift', 'reprimand', 'suspend']);
  assert.equal(p.history[0].docId, hire.id);
  assert.deepEqual(p.history.map((h) => h.annulled), [false, false, false, false, true, false]);
  assert.equal(p.position, 'Стажер (апарат ДВВ)');
  assert.equal(p.state, 'serving');
  assert.deepEqual(p.reprimands.map((x) => x.regNo), [r2.regNo]);
  assert.equal(p.points, 1);
  assert.ok(p.suspendedUntil > Date.now());
  assert.match(stateText(p), /на службі, відсторонено до/);
  // Друга догана, поки перша ще не знята: бали в документі не сходяться з журналом
  assert.equal(p.audit.length, 1);
  assert.match(p.audit[0].text, new RegExp(`${r2.regNo}: оголошена, коли ще не знята догана ${r1.regNo}\\. У документі вказано балів: 0, за журналом: 1\\.`));
  // Через добу відсторонення скінчилося
  assert.equal(registry(Date.now() + 25 * H).persons.get('pp:201').suspendedUntil, null);
});

test('аудит: звільнення без прийняття, зняття без догани, прийняття з чорного списку, без паспорта', () => {
  const { sign, registry } = setup();
  const lift = sign('hr_lift', { action: 'cancel', person: anna, repNo: 'НАК-099' });
  const fire = sign('hr_dismiss', { person: anna, from: 'trainee', ground: 'За власним бажанням' });
  const black = sign('nak_blacklist', { person: anna, dept: 'Секретаріат Апарату Уряду', ground: 'Неодноразове злісне порушення трудової дисципліни', reason: 'ст. 12 ТК', days: 30 });
  const hire = sign('hr_hire', { person: anna, to: 'trainee' });
  sign('hr_reprimand', { person: { name: 'Іван Безпаспортний' }, from: 'trainee', kind: 'remark', had: 0, violation: 'Запізнення' });
  // Людина з довідника: впізнається за паспортом, ім’я — з довідника
  sign('hr_reprimand', { person: { name: 'Марко З.', passport: '103' }, from: 'trainee', kind: 'written', had: 0, violation: 'Запізнення' });

  const { rows, audit, persons } = registry();
  assert.deepEqual(rows.map((r) => r.name), ['Ганна Сторонь', 'Іван Безпаспортний', 'Марко Зразок']);
  const a = persons.get('pp:301');
  assert.equal(a.state, 'serving');
  assert.ok(a.blacklisted && a.blacklisted.regNo === black.regNo);
  assert.deepEqual(a.audit.map((x) => [x.docId, x.text]), [
    [lift.id, `Скасування стягнення ${lift.regNo}: у журналі немає чинного стягнення цієї особи на той момент.`],
    [fire.id, `Звільнення ${fire.regNo}: у журналі немає прийняття чи призначення цієї особи. Можливо, її прийняли ще до ведення журналу.`],
    [hire.id, `Прийняття на службу ${hire.regNo}: на той момент особа була в чорному списку (${black.regNo}).`],
  ]);
  assert.equal(persons.get('id:p3').personId, 'p3');
  assert.equal(persons.get('id:p3').reprimands.length, 1);
  // Усне зауваження — не догана
  const ivan = persons.get('n:іван безпаспортний');
  assert.equal(ivan.reprimands.length, 0);
  assert.deepEqual(ivan.audit.map((x) => x.text), ['Не вказано номер паспорта. Допишіть його в довіднику «Люди» або в наступних документах.']);
  assert.equal(audit.length, 4);
});

test('указ: призначення й звільнення людини з довідника, нагорода, три догани без звільнення', () => {
  const { store, sign, registry } = setup('pm');
  sign('ukz_appoint', { action: 'appoint', person: 'p3', position: 'udo_head', basis: 'за відбором' });
  sign('ukz_award', { recipient: { name: 'Марко Зразок', passport: '103' }, place: 'УДО', award: 'Подяка Прем’єр-міністра штату NG', reason: 'за службу' });
  for (const kind of ['strict', 'written']) sign('hr_reprimand', { person: { name: 'Марко Зразок', passport: '103' }, from: 'udo_head', kind, had: 0, violation: 'Порушення' });
  let p = registry().persons.get('id:p3');
  assert.deepEqual(p.history.map((h) => h.kind), ['appoint', 'award', 'reprimand', 'reprimand']);
  assert.equal(p.position, 'Керівник УДО');
  assert.equal(p.points, 3);
  assert.ok(p.audit.some((x) => x.text === 'Накопичено 3/3 балів стягнень, звільнення в журналі немає.'));
  sign('ukz_appoint', { action: 'dismiss', person: 'p3', ground: 'За власною заявою' });
  p = registry().persons.get('id:p3');
  assert.equal(p.state, 'dismissed');
  assert.equal(p.position, '');
  assert.equal(p.lastPosition, 'Керівник УДО');
  assert.ok(!p.audit.some((x) => x.text.startsWith('Накопичено')));
  // Документи іншого органу в реєстр не потрапляють
  store.list('docs').forEach((d) => { d.side = 'court'; });
  assert.equal(registry().rows.length, 0);
});

test('CSV: роздільник, лапки, захист від формул', () => {
  assert.equal(cell('просто'), 'просто');
  assert.equal(cell('a;b'), '"a;b"');
  assert.equal(cell('він сказав "так"'), '"він сказав ""так"""');
  assert.equal(cell('два\nрядки'), '"два\nрядки"');
  assert.equal(cell(' пробіл'), '" пробіл"');
  for (const bad of ['=1+1', '+380', '-2', '@SUM(A1)', '\tx']) assert.equal(cell(bad)[0] === '"' ? cell(bad)[1] : cell(bad)[0], "'", bad);
  assert.equal(cell('=HYPERLINK("http://x";"y")'), '"\'=HYPERLINK(""http://x"";""y"")"');
  assert.equal(cell(null), '');
  assert.equal(cell(3), '3');
  // Нулі спереду й довгі номери лишаються текстом, без формул; звичайні числа — числами
  assert.equal(cell('0012345'), `${KEEP}0012345`);
  assert.equal(cell('001'), `${KEEP}001`);
  assert.equal(cell('1234567890123'), `${KEEP}1234567890123`);
  for (const plain of ['0', '12345', '1,5', 'А-0012']) assert.equal(cell(plain), plain);
  assert.equal(cell('=0012345'), "'=0012345");
  assert.ok(!cell('0012345').startsWith('='));
  assert.equal(toCsv(['А', 'Б'], [['1', 'x;y']]), '﻿А;Б\r\n1;"x;y"\r\n');
});

test('вивантаження в Excel: журнал, кадри, справи', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'femida-csv-'));
  const { store, sign } = setup();
  sign('hr_hire', { person: { name: '=Злий Жартівник', passport: '401' }, to: 'trainee' });
  sign('hr_reprimand', { person: { name: '=Злий Жартівник', passport: '401' }, from: 'trainee', kind: 'written', had: 0, violation: 'Запізнення; двічі' });
  const info = { documents: dir, userData: dir, temp: path.join(dir, 'tmp'), version: '1.2.0', os: 'Windows' };
  const { actions } = createApi({ store, host: nodeHost().host, info, box, notify: () => {}, changed: () => {}, request: async () => { throw new Error('offline'); } });
  const read = (f) => fs.readFileSync(f, 'utf8');

  const j = await actions.exportCsv({ what: 'journal' });
  assert.equal(j.count, 2);
  assert.equal(path.dirname(j.file), path.join(dir, 'Феміда NG'));
  assert.match(path.basename(j.file), /^Журнал — Уряд \d\d\.\d\d\.\d{4}\.csv$/);
  const text = read(j.file);
  assert.ok(text.startsWith('﻿Номер;Дата;Вид документа;Назва;'));
  assert.equal(text.split('\r\n').length, 4);
  assert.match(text, /\r\nРОЗ-002;[\d. :]+;Догана або зауваження;Про дисциплінарне стягнення: =Злий Жартівник;Ольга Чернетка;чинний;/);

  const r = await actions.exportCsv({ what: 'registry' });
  assert.equal(r.count, 1);
  assert.match(read(r.file), /\r\n'=Злий Жартівник;401;Стажер \(апарат ДВВ\);на службі;РОЗ-002;1;;2;/);
  assert.equal(actions.registry().people.length, 1);
  assert.equal(actions.registryPerson({ key: 'pp:401' }).history.length, 2);
  assert.throws(() => actions.registryPerson({ key: 'pp:0' }), /немає/);

  store.data.settings.side = 'court';
  const c = await actions.exportCsv({ what: 'cases' });
  assert.equal(c.count, 0);
  assert.ok(read(c.file).startsWith('﻿Номер;Назва;Вид;Стан;'));
  await assert.rejects(actions.exportCsv({ what: 'people' }), /Невідома таблиця/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('звіт про проблему: надсилається та помилка, яку показало вікно, ще раз очищена', async () => {
  const { store } = setup();
  const info = { documents: os.tmpdir(), userData: os.tmpdir(), temp: path.join(os.tmpdir(), 'femida-t'), version: '1.2.0', os: 'Windows' };
  let last = 'Впишіть номер.';
  const sent = [];
  const request = async (url, init) => {
    if (!String(url).endsWith('/problem')) throw new Error('offline');
    sent.push({ body: JSON.parse(init.body), auth: init.headers.Authorization });
    return Response.json({});
  };
  const { actions } = createApi({ store, host: nodeHost().host, info, box, notify: () => {}, changed: () => {}, lastError: () => last, request });
  const shown = actions.problemInfo();
  assert.equal(shown.error, 'Впишіть номер.');
  // Поки вікно відкрите, сталася інша помилка — надсилається показана
  last = 'Не вдалося виконати дію: Петро Новак, C:\\Users\\olga\\femida.json';
  assert.deepEqual(await actions.reportProblem({ text: 'Не змінюється номер', error: shown.error }), { sent: true });
  assert.equal(sent[0].body.error, 'Впишіть номер.');
  assert.deepEqual([sent[0].body.version, sent[0].body.text], ['1.2.0', 'Не змінюється номер']);
  assert.equal(sent[0].auth, undefined, 'без сесії бібліотеки');
  // Те, що прийшло з вікна, очищається ще раз: імена, шляхи, пошта
  await actions.reportProblem({ text: 'Друге повідомлення', error: 'Ольга Чернетка: D:\\docs\\x.pdf, olga@mail.test' });
  assert.doesNotMatch(sent[1].body.error, /Ольга|Чернетка|docs|mail/);
  // Вікно показало «немає» — помилка не надсилається
  await actions.reportProblem({ text: 'Третє повідомлення' });
  assert.equal(sent[2].body.error, '');
});

test('«я» в підписаному документі — той персонаж, що підписував, навіть після зміни персонажа', () => {
  const { store, sign, registry } = setup('pm');
  sign('ukz_appoint', { action: 'appoint', person: 'me:gov', position: 'udo_head', basis: 'за відбором' });
  const names = () => [...registry().persons.values()].map((p) => p.name);
  assert.ok(names().includes('Ольга Чернетка'));
  // Інший персонаж став поточним — нагорода лишається за Ольгою
  Object.assign(store.data.settings.profiles.gov, { name: 'Іван Наступник', passport: '999' });
  assert.ok(names().includes('Ольга Чернетка'));
  assert.ok(!names().includes('Іван Наступник'));
});
