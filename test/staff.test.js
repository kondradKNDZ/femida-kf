// Кадри 2.2: груповий наказ, документи інших посадових осіб, схожі люди, дії з картки
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { NOW, people } = require('./samples');
const { Store } = require('../src/engine/store');
const { Court } = require('../src/engine/court');
const { Docs } = require('../src/engine/docs');
const { buildRegistry } = require('../src/engine/registry');
const { similar, pairs } = require('../src/engine/similar');
const { parseCsv } = require('../src/engine/csv');
const { fromTable, kindOf, parseDate } = require('../src/engine/outside');
const { createApi } = require('../src/api');
const { nodeHost, box } = require('./node-host');

const H = 3600e3;
let clock = NOW;
Date.now = () => clock;
const later = (h = 1) => { clock += h * H; };

function setup(position = 'kau') {
  const store = new Store();
  store.data.settings.side = 'gov';
  Object.assign(store.data.settings.profiles.gov, { name: 'Ольга Чернетка', passport: '109', position, ministry: null });
  store.data.people = structuredClone(people);
  const docs = new Docs(store, new Court(store));
  const sign = (type, input) => { later(); return docs.sign({ type, input, force: true }); };
  const registry = () => buildRegistry({ docs: store.list('docs').filter((d) => d.side === 'gov'), people: store.list('people'), me: (s) => store.data.settings.profiles[s], at: Date.now(), outside: store.list('outside').filter((o) => o.side === 'gov') });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'femida-staff-'));
  const nh = nodeHost();
  const info = { documents: dir, userData: dir, temp: path.join(dir, 'tmp'), version: '2.2.0', os: 'Windows' };
  const { actions } = createApi({ store, host: nh.host, info, box, notify: () => {}, changed: () => {}, request: async () => { throw new Error('offline'); } });
  return { store, docs, sign, registry, actions, sys: nh.sys, dir };
}

const petro = { name: 'Петро Новак', passport: '201' };
const anna = { name: 'Ганна Сторонь', passport: '301' };
const ivan = { name: 'Іван Третій', passport: '401' };

test('груповий наказ про прийняття: один документ, троє людей у реєстрі', () => {
  const { sign, registry } = setup();
  const d = sign('hr_hire', { person: petro, to: 'trainee', more: [{ person: anna }, { person: ivan }] });
  assert.equal(d.title, 'Про прийняття на службу Петро Новак та ще 2 особи');
  const text = d.body.join('\n');
  assert.match(text, /таких осіб: 1\) Петро Новак з номером паспорта 201; 2\) Ганна Сторонь з номером паспорта 301; 3\) Іван Третій/);
  const { rows } = registry();
  assert.deepEqual(rows.map((r) => r.name).sort((a, b) => a.localeCompare(b, 'uk')), ['Ганна Сторонь', 'Іван Третій', 'Петро Новак']);
  assert.ok(rows.every((r) => r.state === 'serving'));
  // Без списку — текст той самий, що й раніше
  const one = sign('hr_hire', { person: { name: 'Олег Сам', passport: '501' }, to: 'trainee' });
  assert.equal(one.title, 'Про прийняття на службу Олег Сам');
  assert.match(one.body.join('\n'), /Прийняти Олег Сам з номером паспорта 501 на службу до апарату/);
});

test('груповий наказ про звільнення: кожна посада перевіряється, у реєстрі кожен звільнений', () => {
  const { sign, registry, docs } = setup('pm');
  sign('hr_hire', { person: petro, to: 'trainee' });
  sign('hr_hire', { person: anna, to: 'trainee' });
  const d = sign('hr_dismiss', { person: petro, from: 'trainee', ground: 'За власним бажанням', more: [{ person: anna, from: 'trainee' }] });
  assert.equal(d.title, 'Про звільнення Петро Новак та Ганна Сторонь');
  assert.match(d.body.join('\n'), /Звільнити: 1\) Петро Новак з номером паспорта 201 з посади .+; 2\) Ганна Сторонь/);
  const { rows } = registry();
  assert.ok(rows.every((r) => r.state === 'dismissed'), JSON.stringify(rows.map((r) => r.state)));
  // Посаду, з якої звільняти не можна, видно й у рядку списку
  assert.throws(() => docs.sign({ type: 'hr_dismiss', input: { person: petro, from: 'trainee', ground: 'Х', more: [{ person: anna, from: 'gp' }] } }), /звільняють лише рішенням/);
});

test('груповий указ про нагородження', () => {
  const { sign, registry } = setup('pm');
  const d = sign('ukz_award', { recipient: petro, place: 'УДО', award: 'Подяка', reason: 'за службу', more: [{ recipient: anna, place: 'Апарат Уряду' }] });
  assert.equal(d.title, 'Про нагородження Петро Новак та Ганна Сторонь');
  assert.match(d.body.join('\n'), /Відзначити: Подяка — 1\) Петро Новак з номером паспорта 201, УДО; 2\) Ганна Сторонь з номером паспорта 301, Апарат Уряду — за службу\./);
  assert.equal(registry().rows.filter((r) => r.events === 1).length, 2);
});

test('каталог: обмеження посад діє й усередині списку групового наказу', () => {
  const { docs } = setup('kau');
  const t = docs.catalogue().find((x) => x.key === 'hr_dismiss');
  const row = t.fields.find((f) => f.k === 'more');
  const outer = t.fields.find((f) => f.k === 'from').options.map((o) => o.v);
  assert.deepEqual(row.fields.find((f) => f.k === 'from').options.map((o) => o.v), outer);
});

test('документи інших посадових осіб: в історії, аудиті й зі зняттям власним документом', async () => {
  const { sign, registry, actions } = setup();
  later();
  const hire = await actions.saveOutside({ kind: 'hire', name: 'Петро Новак', passport: '201', date: '2026-12-01', regNo: 'НАК-015', signer: 'Іван Головний', post: 'Стажер' });
  await actions.saveOutside({ kind: 'reprimand', level: 'strict', name: 'петро новак', passport: '', date: '2026-12-02', regNo: 'НАК-016', note: 'Прогул', post: 'Стажер' });
  later(24 * 30);
  sign('hr_lift', { action: 'lift', person: petro, kind: 'strict', repNo: 'НАК-016' });
  const { rows, persons, audit } = registry();
  assert.equal(rows.length, 1);
  const p = persons.get('pp:201');
  assert.deepEqual(p.history.map((h) => [h.kind, h.regNo, Boolean(h.ext)]), [['hire', 'НАК-015', true], ['reprimand', 'НАК-016', true], ['lift', p.history[2].regNo, false]]);
  assert.equal(p.history[0].signer, 'Іван Головний');
  assert.equal(p.reprimands.length, 0);
  assert.equal(audit.length, 0, JSON.stringify(audit));
  // Звільнення без прийняття — зауваження з посиланням на чужий запис
  await actions.saveOutside({ kind: 'dismiss', name: 'Ганна Сторонь', passport: '301', date: '2026-12-03' });
  const a = registry().audit.find((x) => x.name === 'Ганна Сторонь' && x.ext);
  assert.match(a.text, /Звільнення без номера: у журналі немає прийняття/);
  // Інший орган цих записів не бачить; видалення прибирає з реєстру
  const r = actions.registry();
  assert.equal(r.outside.length, 3);
  actions.removeOutside({ id: hire.id });
  assert.equal(actions.registry().outside.length, 2);
  assert.throws(() => actions.saveOutside({ kind: 'hire', name: '', date: '2026-12-01' }), /ім’я/);
  assert.throws(() => actions.saveOutside({ kind: 'hire', name: 'Х', date: 'вчора' }), /дату/);
});

test('таблиця CSV: UTF-8 і windows-1251, повтори не додаються, погані рядки пояснюються', async () => {
  const { actions, sys, dir, registry } = setup();
  const csv = 'Дата;Номер;Подія;Ім’я;Паспорт;Посада;Підписав;Примітка\r\n01.12.2026;НАК-1;Прийняття;Петро Новак;201;Стажер;Іван;\r\n02.12.2026;НАК-2;Сувора догана;Петро Новак;201;Стажер;Іван;Прогул\r\n03.12.2026;;Щось дивне;Петро Новак;;;;\r\n';
  const utf = path.join(dir, 'a.csv');
  fs.writeFileSync(utf, `\uFEFF${csv}`);
  sys.opens.push(utf);
  const r = await actions.importOutside();
  assert.deepEqual([r.added, r.dup, r.skippedCount], [2, 0, 1]);
  assert.deepEqual(r.skipped[0], { line: 4, why: 'невідома подія «Щось дивне»' });
  // Той самий файл ще раз — нічого нового
  sys.opens.push(utf);
  assert.equal((await actions.importOutside()).dup, 2);
  // Excel «CSV» з українською Windows — windows-1251
  const ansi = path.join(dir, 'b.csv');
  const enc = (s) => Buffer.from([...s].map((c) => { for (let b = 0; b < 256; b += 1) if (new TextDecoder('windows-1251').decode(Uint8Array.of(b)) === c) return b; return 63; }));
  fs.writeFileSync(ansi, enc('Дата;Подія;Ім’я\r\n05.12.2026;Звільнення;Ганна Сторонь\r\n'));
  sys.opens.push(ansi);
  assert.equal((await actions.importOutside()).added, 1);
  assert.ok(registry().rows.some((x) => x.name === 'Ганна Сторонь'));
  // Без потрібних стовпців — пояснення
  fs.writeFileSync(ansi, 'a;b\r\n1;2\r\n');
  sys.opens.push(ansi);
  await assert.rejects(actions.importOutside(), /Не знайдено стовпців/);
  // Зразок таблиці читається назад
  const t = await actions.outsideTemplate();
  assert.equal(fromTable(parseCsv(fs.readFileSync(t.file, 'utf8')), 'gov').rows.length, 3);
});

test('події й дати з таблиці', () => {
  assert.deepEqual(kindOf('Сувора догана'), { kind: 'reprimand', level: 'strict' });
  assert.deepEqual(kindOf('виключення з ЧС'), { kind: 'unblacklist' });
  assert.deepEqual(kindOf('Зняття догани'), { kind: 'lift' });
  assert.deepEqual(kindOf('Переведення'), { kind: 'appoint' });
  assert.equal(kindOf('обід'), null);
  assert.ok(parseDate('17.12.2026') && parseDate('2026-12-17 14:30') && parseDate('17/12/26'));
  assert.equal(parseDate('31.13.2026'), null);
});

test('схожі імена', () => {
  assert.ok(similar('Mimi Diamond', 'Mimi Diamond/Anton'));
  assert.ok(similar('Петро  Новак', 'петро новак'));
  assert.ok(similar('Новак Петро', 'Петро Новак'));
  assert.ok(similar('Олександра Коваль', 'Олександра Ковал'));
  assert.ok(!similar('Mimi', 'Mimi Diamond'));
  assert.ok(!similar('Іван Петров', 'Іван Сидоров'));
  const list = [{ name: 'Mimi Diamond', passport: '' }, { name: 'Mimi Diamond/Anton', passport: '5' }, { name: 'Інша Особа', passport: '5' }, { name: 'Mimi Diamond', passport: '6' }];
  assert.deepEqual(pairs(list).map(([a, b, why]) => [a.name, b.name, why]), [['Mimi Diamond', 'Mimi Diamond/Anton', 'name'], ['Mimi Diamond', 'Mimi Diamond', 'name'], ['Mimi Diamond/Anton', 'Інша Особа', 'passport']]);
});

test('реєстр підказує схожих людей; довідник об’єднує записи разом із посиланнями', async () => {
  const { sign, registry, actions, store } = setup('pm');
  actions.saveOutside({ kind: 'hire', name: 'Mimi Diamond', date: '2026-12-01' });
  sign('hr_hire', { person: { name: 'Mimi Diamond/Anton', passport: '777' }, to: 'trainee' });
  const a = registry().audit.filter((x) => /Схоже на/.test(x.text));
  assert.equal(a.length, 2);
  assert.ok(a[0].fix.person);

  store.data.people.push({ id: 'd1', name: 'Олег Двійник', passport: '', position: 'trainee' }, { id: 'd2', name: 'олег двійник', passport: '888', position: 'trainee' });
  store.data.drafts.push({ id: 'dr1', side: 'gov', type: 'x', input: { someone: 'd2', list: [{ p: 'd2' }] } });
  assert.deepEqual(actions.peopleTwins().filter((x) => x.a === 'd1'), [{ a: 'd1', b: 'd2', why: 'name' }]);
  actions.mergePeople({ keep: 'd1', drop: 'd2' });
  assert.equal(store.get('people', 'd2'), null);
  assert.equal(store.get('people', 'd1').passport, '888');
  assert.deepEqual(store.get('drafts', 'dr1').input, { someone: 'd1', list: [{ p: 'd1' }] });
  assert.throws(() => actions.mergePeople({ keep: 'd1', drop: 'd1' }), /немає/);
});

test('картка людини знає посаду для форми й рівень останньої догани', () => {
  const { sign, registry } = setup();
  sign('hr_hire', { person: petro, to: 'trainee' });
  const rep = sign('hr_reprimand', { person: petro, from: 'trainee', kind: 'strict', had: 0, violation: 'Прогул' });
  const p = registry().persons.get('pp:201');
  assert.equal(p.postKey, 'trainee');
  assert.deepEqual([p.reprimands[0].level, p.reprimands[0].regNo], ['strict', rep.regNo]);
  // 3 бали без звільнення — підказка «Звільнити» з підставою
  sign('hr_reprimand', { person: petro, from: 'trainee', kind: 'written', had: 2, violation: 'Ще' });
  const fix = registry().persons.get('pp:201').audit.find((x) => x.fix?.type);
  assert.deepEqual(fix.fix, { type: 'hr_dismiss', label: 'Звільнити', ground: 'Накопичення трьох доган (3/3)' });
});

test('старі дані без документів інших осіб відкриваються; пошкоджені записи відкидаються', () => {
  const s = new Store();
  const raw = { ...s.full(), outside: [{ id: 'o1', side: 'gov', kind: 'hire', name: 'А', date: 1 }, { id: 'o2', side: 'nope', kind: 'hire', name: 'Б', date: 1 }, { id: 'o3', side: 'gov', kind: 'hire', name: 'В' }] };
  s.replace(raw);
  assert.deepEqual(s.list('outside').map((o) => o.id), ['o1']);
  const { outside, ...old } = raw;
  s.replace(old);
  assert.deepEqual(s.list('outside'), []);
});
