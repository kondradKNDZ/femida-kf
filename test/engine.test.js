const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { NOW, people, cases, samples } = require('./samples');
const golden = require('./golden.json');
const { Store } = require('../src/engine/store');
const { Court, parseIndictment } = require('../src/engine/court');
const { Docs, LawError } = require('../src/engine/docs');
const { BY_KEY } = require('../src/engine/doctypes');
const { SIDES } = require('../src/engine/positions');
const { Targets, webhookUrl, discordApp } = require('../src/engine/targets');
const { createSender, batches } = require('../src/sender');
const { createLogin } = require('../src/discord');
const { fakeOAuth } = require('./fake-oauth');
const { Scheduler } = require('../src/scheduler');
const { cleanLayout, templateOf } = require('../src/engine/layout');
const { scrub, scrubText } = require('../src/engine/util');

Date.now = () => NOW;

function setup(position, file = null) {
  const store = new Store(file);
  const [key, ministry = null] = position.split(':');
  const side = Object.keys(SIDES).find((k) => SIDES[k].positions.includes(key));
  store.data.settings.side = side;
  Object.assign(store.data.settings.profiles[side], { name: 'Тест Підписант', passport: '1', position: key, ministry });
  store.data.people = structuredClone(people);
  store.data.cases = structuredClone(cases);
  return { store, docs: new Docs(store, new Court(store)) };
}

test('кожен документ збігається з порталом дослівно', () => {
  samples.forEach(([position, type, input], i) => {
    const name = `${position} / ${type} / ${input.kind ?? input.court ?? ''} (${i})`;
    const want = golden[i];
    assert.ok(!want.error, `${name}: ${want.error}`);
    const { docs } = setup(position);
    const options = { approver: 'Юрій Макет' };
    const p = docs.preview({ type, input, options });
    assert.equal(p.missing, null, name);
    assert.equal(p.law, null, name);
    const d = docs.sign({ type, input, options });
    for (const k of ['title', 'body', 'heading', 'organ', 'seal', 'formal', 'classification', 'signerTitle']) {
      assert.deepEqual(d[k], want[k], `${name}: ${k}`);
      assert.deepEqual(p.doc[k], want[k], `${name}: перегляд, ${k}`);
    }
    assert.equal(d.regNo, want.label === 'ЗАКОН' ? '1' : `${want.label}-001`, name);
    assert.equal(docs.needsApproval(BY_KEY[type]), want.approval, name);
  });
});

test('порожня форма кожного виду показує бланк без технічних слів', () => {
  for (const position of Object.values(SIDES).flatMap((s) => s.positions).map((p) => (p === 'dep_min' ? 'dep_min:mju' : p))) {
    const { docs } = setup(position);
    for (const t of docs.catalogue()) {
      // Порожня форма, а далі кожне значення кожного списку окремо
      for (const input of [{}, ...t.fields.flatMap((f) => (f.type === 'sel' ? f.options.map((o) => ({ [f.k]: o.v })) : []))]) {
        const p = docs.preview({ type: t.key, input });
        const name = `${position} ${t.key} ${JSON.stringify(input)}`;
        assert.ok(p.missing, name);
        assert.doesNotMatch(JSON.stringify(p.doc), /undefined|NaN|\[object|"null/, name);
      }
    }
  }
});

test('кадрові акти: межі повноважень', () => {
  const person = { name: 'Дарина Приклад', passport: '102' };
  const sign = (position, type, input, force = false) => setup(position).docs.sign({ type, input: { person, ...input }, force });
  assert.throws(() => sign('judge', 'hr_appoint', { to: 'court_sec' }), LawError);
  assert.throws(() => sign('judge', 'hr_appoint', { to: 'judge', approvedBy: 'х' }), LawError);
  assert.throws(() => sign('judge', 'hr_dismiss', { from: 'court_sec', ground: 'х' }), /посада не видає/);
  assert.throws(() => sign('judge_appeal', 'hr_suspend', { from: 'judge', hours: 24, ground: 'х' }), /ухвалою Апеляційного суду/);
  assert.throws(() => sign('kau', 'hr_reprimand', { from: 'trainee', kind: 'strict', violation: 'х' }), LawError);
  assert.throws(() => sign('kau', 'hr_suspend', { from: 'trainee', hours: 72, ground: 'х' }), /не більше 48/);
  assert.throws(() => sign('pm', 'hr_dismiss', { from: 'lawyer', ground: 'х' }), /Міністр юстиції/);
  assert.throws(() => sign('min_mf', 'hr_appoint', { to: 'dep_min:mo' }), LawError);
  assert.equal(sign('kau', 'hr_suspend', { from: 'trainee', hours: 72, ground: 'х' }, true).regNo, 'РОЗ-001');
  // Заступники міністрів кадрових актів не видають, крім заступника Міністра юстиції щодо адвокатів
  const keys = (position) => setup(position).docs.catalogue().filter((t) => t.group === 'hr').map((t) => t.key);
  assert.deepEqual(keys('dep_min:mf'), []);
  assert.deepEqual(keys('dep_min:mju'), ['hr_reprimand', 'hr_lift', 'hr_suspend', 'hr_dismiss']);
  for (const p of Object.values(SIDES).flatMap((s) => s.positions)) {
    for (const t of setup(p === 'dep_min' ? 'dep_min:mju' : p).docs.catalogue()) for (const f of t.fields) assert.ok(!f.options || f.options.length, `${p} ${t.key}: порожній список «${f.label}»`);
  }
});

test('анулювання: указ — указом, решта — актом свого органу', () => {
  const annul = (position, type, input) => { const { docs } = setup(position); return docs.annul(docs.sign({ type, input }).id, 'Помилка в тексті'); };
  const ukz = annul('pm', 'ukz', { title: 'Про щось', points: 'Пункт' });
  assert.deepEqual([ukz.regNo, ukz.heading[0], ukz.body[1], ukz.formal], ['УКЗ-002', 'УКАЗ', 'ПОСТАНОВЛЯЮ:', true]);
  const nak = annul('dep_min:mf', 'nak', { title: 'Про щось', points: 'Пункт' });
  assert.deepEqual([nak.regNo, nak.organ, nak.signerTitle], ['НАК-002', 'МІНІСТЕРСТВО ФІНАНСІВ ШТАТУ NG', 'Заступник Міністра (МФ)']);
  assert.equal(annul('ka_head', 'roz', { category: 'Кадрове', title: 'Про щось', points: 'Пункт' }).heading[1], 'Голови Державної Колегії Адвокатів');
  assert.equal(setup('pm').docs.sign({ type: 'law', input: { title: 'Про щось', text: 'Стаття 1', adoptedAt: NOW } }).regNo, '1');
});

test('акт прокурорської перевірки', () => {
  const { docs } = setup('gp');
  const d = docs.sign({ type: 'act_inspect', input: { org: 'НПУ', kind: 'Планова', basisNo: 'ПОСТ-014', at: NOW, head: 'p7', subject: ['Службова документація'], level: 'добрий', findings: 'немає' } });
  assert.equal(d.regNo, 'СЛ-001');
  assert.equal(d.classification, 'ДЛЯ СЛУЖБОВОГО КОРИСТУВАННЯ');
  assert.equal(d.body[1], 'Голова комісії: Генеральний прокурор штату NG Юрій Макет.');
  assert.equal(d.body.at(-1), 'Прокурорський припис не виносився.');
});

test('приховані поля не заважають підписати', () => {
  const { docs } = setup('judge_appeal');
  // Спершу обирали перенесення, потім передумали
  const d = docs.sign({ type: 'ukh', input: { kind: 'close', case: 'c2', postponeGround: 'composition', closed: true, descr: 'а', motive: 'б' } });
  assert.equal(d.fields.postponeGround, undefined);
});

test('зауваження за законом можна пропустити, порожнє поле — ні', () => {
  const { docs } = setup('judge');
  const input = { kind: 'open', case: 'c2', hearingAt: NOW + 3600e3, place: 'Капітолій', descr: 'а', motive: 'б' };
  assert.throws(() => docs.sign({ type: 'ukh', input }), LawError);
  assert.equal(docs.sign({ type: 'ukh', input, force: true }).status, 'published');
  assert.throws(() => docs.sign({ type: 'ukh', input: { ...input, descr: '' }, force: true }), /Описова частина/);
  const p = setup('pros').docs;
  assert.throws(() => p.sign({ type: 'obv', input: { court: 'first', text: 'а' } }), LawError);
  assert.equal(p.sign({ type: 'obv', input: { court: 'first', text: 'а' }, options: { approver: 'Юрій Макет' } }).approval.approverName, 'Юрій Макет');
});

test('номери: свій номер зсуває рахунок, повтор помічається, видалений звільняється', () => {
  const { docs } = setup('pros');
  const sign = (options = {}, force = false) => docs.sign({ type: 'prp', input: { org: 'НПУ', text: 'а' }, options, force });
  assert.equal(sign().regNo, 'ПРП-001');
  assert.equal(sign({ regNo: '№ ПРП-040' }).regNo, 'ПРП-040');
  const last = sign();
  assert.equal(last.regNo, 'ПРП-041');
  assert.throws(() => sign({ regNo: 'ПРП-040' }), LawError);
  docs.remove(last.id);
  assert.equal(sign().regNo, 'ПРП-041');
  assert.equal(sign({ regNo: '00-14' }).regNo, '00-14');
  assert.equal(sign().regNo, 'ПРП-042');
});

test('справа: перший акт реєструє, рішення змінює стан', () => {
  const { store, docs } = setup('judge');
  const parts = { descr: 'а', motive: 'б' };
  docs.sign({ type: 'ukh', input: { kind: 'open', case: 'c1', hearingAt: NOW + 30 * 3600e3, place: 'Капітолій', ...parts } });
  const c = store.get('cases', 'c1');
  assert.deepEqual([c.no, c.status, c.judgeName, c.hearing.place], ['1-001/2026', 'hearing', 'Тест Підписант', 'Капітолій']);
  docs.sign({ type: 'sud', input: { kind: 'civil', case: 'c1', decision: 'yes', ...parts } });
  assert.equal(c.status, 'decided');
  assert.equal(c.docs.length, 2);
});

test('обвинувальний акт створює судову справу й закриває справу прокуратури', () => {
  const { store, docs } = setup('gp');
  const pc = docs.court.savePcase({ title: 'Матеріали НПУ', from: 'НПУ' });
  docs.sign({ type: 'post', input: { kind: 'accept', text: 'а' }, options: { pcase: pc.id } });
  assert.equal(pc.status, 'opened');
  docs.sign({ type: 'obv', input: { court: 'first', text: '- Визнати **Петра Умовного** з номером паспорта 777 винним за ч. 1 ст. 5 КК' }, options: { pcase: pc.id } });
  assert.equal(pc.status, 'court');
  const c = store.list('cases').at(-1);
  assert.deepEqual([c.defendant, c.title], [{ name: 'Петра Умовного', passport: '777' }, 'Обвинувачення Петра Умовного за ч. 1 ст. 5 (ОБВ-001)']);
  assert.equal(parseIndictment('Визнати **А А А** та Визнати **Б Б Б** винними').count, 2);
});

test('анулювання окремим актом', () => {
  for (const [position, type, input, no] of [['pros', 'prp', { org: 'НПУ', text: 'а' }, 'ПОСТ-001'], ['judge', 'ukh', { kind: 'close', case: 'c1', descr: 'а', motive: 'б' }, 'СУД-001']]) {
    const { docs } = setup(position);
    const d = docs.sign({ type, input });
    assert.throws(() => docs.annul(d.id, ' '), /підставу/);
    const act = docs.annul(d.id, 'Помилка в тексті.');
    assert.equal(act.regNo, no);
    assert.equal(act.body.at(-1), '2. Документ втрачає чинність з моменту оприлюднення цього акта.');
    assert.match(act.body.at(-2), /Підстава: Помилка в тексті\.$/);
    assert.equal(docs.view(d.id).status, 'annulled');
    assert.throws(() => docs.annul(d.id, 'ще раз помилка'), /чинний/);
  }
});

test('фраза про оприлюднення змінюється в тексті', () => {
  const { store, docs } = setup('judge');
  const input = { kind: 'close', case: 'c1', descr: 'а', motive: 'б' };
  assert.match(docs.sign({ type: 'ukh', input }).body.at(-1), /оприлюднення на Державному порталі штату NG \(/);
  store.data.settings.phrase = 'в офіційному каналі суду';
  assert.match(docs.sign({ type: 'ukh', input }).body.at(-1), /оприлюднення в офіційному каналі суду \(/);
  store.data.settings.phrase = '';
  assert.match(docs.sign({ type: 'ukh', input }).body.at(-1), /оприлюднення \(ст/);
});

test('журнал: пошук по тексту документа', () => {
  const { docs } = setup('judge');
  docs.sign({ type: 'ukh', input: { kind: 'close', case: 'c1', descr: 'а', motive: 'б' }, options: { override: { on: true, head1: 'ДОВІДКА', head2: 'Особлива', title: 'Своя назва', signerTitle: '', body: 'Перший абзац про **Петра Умовного**\n\nДругий абзац' } } });
  const [row] = docs.list();
  assert.equal(row.text, undefined, 'у списку журналу тексту немає');
  for (const part of ['Своя назва', 'ДОВІДКА', 'особлива', 'про Петра Умовного', 'ДРУГИЙ абзац', row.regNo, row.verify, 'Тест']) assert.deepEqual(docs.search(` ${part} `), [row.id], part);
  assert.deepEqual(docs.search('**Петра'), [], 'розмітки «**» в пошуку немає');
  assert.deepEqual(docs.search('Своя назва', 'ukh'), [row.id]);
  assert.deepEqual(docs.search('Своя назва', 'post'), []);
  // Змінився документ — змінився й пошук
  docs.store.get('docs', row.id).body = ['Новий текст'];
  assert.deepEqual(docs.search('Другий абзац'), []);
  assert.deepEqual(docs.search('новий текст'), [row.id]);
});

test('звіт про проблему: без посилань і шляхів, до 300 знаків', () => {
  assert.equal(scrub("Не вдалося виконати дію: ENOENT: no such file, open 'C:\\Users\\Іван Петренко\\Феміда NG\\НАК-001.png'"), 'Не вдалося виконати дію: ENOENT: no such file, open …');
  assert.equal(scrub('Помилка C:\\Users\\Іван\\a.png'), 'Помилка …');
  assert.equal(scrub('Не прийняв https://discord.com/api/webhooks/1/abc і www.site.test/x'), 'Не прийняв … і …');
  assert.equal(scrub('EACCES /home/user/.config/femida.json і \\\\server\\share'), 'EACCES … і …');
  assert.equal(scrub('Строк за ч. 1/2 ст. 5 минув.'), 'Строк за ч. 1/2 ст. 5 минув.');
  assert.equal(scrub('я'.repeat(400)).length, 300);
  assert.equal(scrub(undefined), '');
  // Пошта й довгі цитати (текст документа, відповідь сервера) не потрапляють у звіт; короткі лапки лишаються
  assert.equal(scrub('Не надіслано на ivan.petrenko+ng@mail.example.com'), 'Не надіслано на …');
  assert.equal(scrub('Сервер відповів: "Користувач Іван Петренко не має доступу до каналу"'), 'Сервер відповів: «…»');
  assert.equal(scrub('Анулювати документ «Про призначення Петра Умовного міністром» не можна'), 'Анулювати документ «…» не можна');
  assert.equal(scrub('Поле «Номер» порожнє, "ПРП" теж'), 'Поле «Номер» порожнє, "ПРП" теж');
});

test('звіт про проблему: текст людини — рядки лишаються, посилань, шляхів і ключів немає, до 2000 знаків', () => {
  assert.equal(scrubText('Не надсилає в канал.\r\n\r\n\r\n\r\nВебхук https://discord.com/api/webhooks/123/abc-DEF_ghi\nабо discord.com/api/webhooks/1/x'), 'Не надсилає в канал.\n\nВебхук …\nабо …');
  // Шлях Windows може мати пробіли, тож прибирається до кінця рядка
  assert.equal(scrubText('Шлях C:\\Users\\Іван Петренко\\a.png\nі /home/ivan/femida.json'), 'Шлях …\nі …');
  assert.equal(scrubText(`ключ ${'A'.repeat(50)} і webhooks/9/${'b'.repeat(20)}`), 'ключ … і …');
  assert.equal(scrubText(`токен ${'a'.repeat(26)}.${'b'.repeat(6)}.${'c'.repeat(27)} кінець`), 'токен … кінець');
  assert.equal(scrubText('Строк за ч. 1/2 ст. 5 минув.   Далі'), 'Строк за ч. 1/2 ст. 5 минув. Далі');
  assert.equal(scrubText('я'.repeat(2500)).length, 2000);
  assert.equal(scrubText(null), '');
  assert.equal(scrubText('Пишіть на ivan@mail.example.com або в Telegram @ivan'), 'Пишіть на … або в Telegram @ivan');
});

test('ручна правка тексту', () => {
  const { docs } = setup('judge');
  const input = { kind: 'close', case: 'c1', descr: 'а', motive: 'б' };
  const { auto, doc } = docs.preview({ type: 'ukh', input });
  const same = docs.preview({ type: 'ukh', input, options: { override: { on: true, ...auto } } }).doc;
  for (const k of ['title', 'heading', 'body']) assert.deepEqual(same[k], doc[k]);
  const d = docs.sign({ type: 'ukh', input, options: { override: { on: true, head1: 'ДОВІДКА', head2: '', title: 'Своя', signerTitle: 'В. о. судді', body: 'Перший\n\nДругий' } } });
  assert.equal(d.signerTitle, 'В. о. судді');
  assert.deepEqual([d.heading, d.title, d.body], [['ДОВІДКА'], 'Своя', ['Перший', 'Другий']]);
});

test('файл даних: перезапуск, пошкодження, резервна копія', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'femida-'));
  const file = path.join(dir, 'дані', 'femida.json');
  const { store, docs } = setup('pros', file);
  docs.sign({ type: 'prp', input: { org: 'НПУ', text: 'а' } });
  docs.sign({ type: 'prp', input: { org: 'СБУ', text: 'б' } });
  assert.equal(new Store(file).list('docs').length, 2);
  fs.writeFileSync(file, '{"v":1,');
  const back = new Store(file);
  assert.equal(back.list('docs').length, 1);
  back.save();
  assert.equal(new Store(file).list('docs').length, 1);
  assert.throws(() => back.replace({ hello: 1 }), /не файл даних/);
  back.replace(JSON.parse(JSON.stringify(store.data)));
  assert.equal(new Store(file).list('docs').length, 2);
  fs.writeFileSync(file, 'x'); fs.writeFileSync(`${file}.bak`, 'y');
  assert.equal(new Store(file).list('docs').length, 0);
  assert.equal(fs.readdirSync(path.dirname(file)).filter((x) => x.includes('.broken-')).length, 2);
  fs.rmSync(dir, { recursive: true });
});

test('зображення: окремі файли, перехід зі старого формату, резервна копія', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'femida-'));
  const file = path.join(dir, 'femida.json');
  const assetsDir = path.join(dir, 'assets');
  const url = (type, text) => `data:image/${type};base64,${Buffer.from(text).toString('base64')}`;
  const pen = url('png', 'підпис'), seal = url('jpeg', 'печатка'), mark = url('webp', 'штамп');
  const key = (u) => require('crypto').createHash('sha256').update(u).digest('hex').slice(0, 16);
  const json = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const inline = (raw) => Object.values(raw.assets).filter((v) => v.startsWith('data:')).length;

  // Старий формат: зображення всередині JSON, і .bak теж старий
  const old = new Store(); // лише в пам’яті
  const side = 'court';
  old.data.settings.side = side;
  Object.assign(old.data.settings.profiles[side], { signature: key(pen), seal: key(seal) });
  old.data.stamps.push({ id: 's1', name: 'Штамп', asset: key(mark) });
  const legacy = { ...old.data, assets: { [key(pen)]: pen, [key(seal)]: seal, [key(mark)]: mark } };
  fs.writeFileSync(file, JSON.stringify(legacy));
  fs.writeFileSync(`${file}.bak`, JSON.stringify(legacy));

  const a = new Store(file);
  assert.equal(a.image(key(pen)), pen);
  assert.equal(a.image(key(seal)), seal);
  assert.equal(a.image('немає'), null);
  assert.equal(a.image(null), null);
  // Файли вже на диску, а JSON ще старий — збій тут нічого не губить
  assert.deepEqual(fs.readdirSync(assetsDir).sort(), [`${key(seal)}.jpg`, `${key(pen)}.png`, `${key(mark)}.webp`].sort());
  assert.deepEqual(fs.readFileSync(path.join(assetsDir, `${key(seal)}.jpg`)), Buffer.from('печатка'));
  assert.equal(inline(json()), 3);
  a.save();
  assert.deepEqual(json().assets, { [key(pen)]: 'png', [key(seal)]: 'jpeg', [key(mark)]: 'webp' });
  // Попередня версія лишається в .bak — у старому форматі, і вона відкривається
  assert.equal(inline(JSON.parse(fs.readFileSync(`${file}.bak`, 'utf8'))), 3);
  fs.writeFileSync(file, '{');
  const r = new Store(file);
  assert.ok(r.restored);
  assert.equal(r.image(key(seal)), seal);
  r.save();
  assert.equal(inline(json()), 0);

  // Перезапуск: зображення читаються з файлів
  const b = new Store(file);
  assert.equal(b.image(key(pen)), pen);
  assert.equal(b.image(key(mark)), mark);
  assert.equal(b.data.assets[key(pen)], 'png');

  // Нове зображення: файл одразу, JSON — лише ключ
  const extra = url('png', 'новий підпис');
  const id = b.asset(extra);
  assert.equal(id, key(extra));
  assert.ok(fs.existsSync(path.join(assetsDir, `${id}.png`)));
  assert.equal(b.asset(extra), id);
  b.save();
  assert.equal(json().assets[id], 'png');
  assert.ok(fs.statSync(file).size < 2000, 'JSON без вбудованих зображень');

  // Резервна копія — один файл у старому форматі; відновлення в іншому місці розкладає зображення у файли
  const backup = JSON.parse(JSON.stringify(b.full()));
  assert.equal(backup.assets[id], extra);
  assert.equal(inline(backup), 4);
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'femida-'));
  const file2 = path.join(dir2, 'femida.json');
  const c = new Store(file2);
  c.replace(backup);
  assert.equal(c.image(id), extra);
  assert.equal(fs.readdirSync(path.join(dir2, 'assets')).length, 4);
  assert.equal(inline(JSON.parse(fs.readFileSync(file2, 'utf8'))), 0);
  assert.equal(new Store(file2).image(key(seal)), seal);
  // У пам’яті (тести) теж працює
  const mem = new Store();
  mem.replace(backup);
  assert.equal(mem.image(key(mark)), mark);
  assert.deepEqual(mem.full().assets, backup.assets);

  // Файлів немає — дані відкриваються, зображень просто немає
  fs.rmSync(assetsDir, { recursive: true });
  const d = new Store(file);
  assert.equal(d.list('stamps').length, 1);
  assert.equal(d.image(key(pen)), null);
  assert.deepEqual(d.full().assets, {});
  d.save();
  assert.equal(json().assets[key(pen)], 'png', 'ключ лишається: файл можна повернути');
  // Ключ загубила старіша версія, а файл є — зображення знаходиться
  fs.mkdirSync(assetsDir);
  fs.writeFileSync(path.join(assetsDir, `${key(mark)}.webp`), 'штамп');
  const e = new Store(file);
  delete e.data.assets[key(mark)];
  assert.equal(e.image(key(mark)), mark);
  assert.equal(e.image('../femida'), null);
  // Файл є, але прочитати не вдалося (тут — тека замість файлу): null не запам’ятовується, копія не робиться без нього
  const f = new Store(file);
  fs.mkdirSync(path.join(assetsDir, `${key(pen)}.png`));
  assert.equal(f.image(key(pen)), null);
  assert.throws(() => f.full(), /Не вдалося прочитати зображення .*спробуйте ще раз/);
  fs.rmdirSync(path.join(assetsDir, `${key(pen)}.png`));
  fs.writeFileSync(path.join(assetsDir, `${key(pen)}.png`), 'підпис');
  assert.equal(f.image(key(pen)), pen, 'наступна спроба читає файл');
  assert.equal(f.full().assets[key(pen)], pen);
  // Чужі ключі й види відкидаються
  e.replace({ ...e.data, assets: { '../x': 'png', [key(pen)]: 'gif', [key(seal)]: 'jpeg' } });
  assert.deepEqual(Object.keys(e.data.assets), [key(seal)]);
  fs.rmSync(dir, { recursive: true });
  fs.rmSync(dir2, { recursive: true });
});

test('зображення: невдалий запис файлу лишає зображення в JSON', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'femida-'));
  const file = path.join(dir, 'femida.json');
  // На місці теки assets — файл: записати зображення неможливо
  fs.writeFileSync(path.join(dir, 'assets'), '');
  const s = new Store(file);
  const pen = `data:image/png;base64,${Buffer.from('підпис').toString('base64')}`;
  const id = s.asset(pen);
  s.save();
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).assets[id], pen);
  assert.equal(new Store(file).image(id), pen);
  // Тека з’явилася — наступний запис переносить зображення у файл
  fs.rmSync(path.join(dir, 'assets'));
  const t = new Store(file);
  t.save();
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).assets[id], 'png');
  assert.equal(new Store(file).image(id), pen);
  fs.rmSync(dir, { recursive: true });
});

test('нумерація: вигляд, продовження, зміна й звільнення номера', () => {
  const { store, docs } = setup('pros');
  const sign = (options) => docs.sign({ type: 'prp', input: { org: 'НПУ', text: 'а' }, options });
  assert.equal(sign().regNo, 'ПРП-001');
  docs.saveNumbering([{ label: 'ПРП', pre: '00-', next: '14', post: '/2026' }]);
  const a = sign();
  assert.equal(a.regNo, '00-14/2026');
  assert.equal(sign({ regNo: '00-20/2026' }).regNo, '00-20/2026');
  assert.equal(sign().regNo, '00-21/2026');
  assert.equal(sign({ regNo: 'Б/Н' }).regNo, 'Б/Н');
  const b = sign();
  assert.equal(b.regNo, '00-22/2026');
  docs.remove(b.id);
  assert.equal(docs.numbering().find((r) => r.label === 'ПРП').next, '22');
  assert.throws(() => docs.renumber(a.id, '00-20/2026'), LawError);
  docs.renumber(a.id, '00-30/2026');
  assert.equal(sign().regNo, '00-31/2026');
  const act = docs.annul(a.id, 'Помилка в тексті');
  docs.renumber(a.id, 'ПРП-7');
  docs.renumber(act.id, 'ПОСТ-99');
  assert.match(docs.view(act.id).body.join(' '), /Анулювати документ ПРП-7 «/);
  assert.equal(docs.view(a.id).annul.docNo, 'ПОСТ-99');
  for (const next of ['', '0', 'а', '-1']) assert.throws(() => docs.saveNumbering([{ label: 'ПРП', pre: '', next, post: '' }]), /від 1/);
  store.replace(JSON.parse(JSON.stringify(store.data)));
  assert.equal(sign().regNo, '00-32/2026');
});

test('місця публікації: адреси, шифрування, позначка', () => {
  const { store, docs } = setup('pros');
  const targets = new Targets(store, { lock: (x) => Buffer.from(x).toString('base64'), open: (x) => Buffer.from(x, 'base64').toString() });
  const hook = `https://discord.com/api/webhooks/${'1'.repeat(19)}/${'a'.repeat(68)}`;
  assert.equal(webhookUrl(hook.replace('discord.com/api', 'ptb.discord.com/api/v10')), hook);
  for (const bad of ['', 'https://evil.com/api/webhooks/1/2', hook.replace('discord.com', 'discord.com.evil.com'), hook.replace('https', 'http'), `${hook}/../x`]) assert.equal(webhookUrl(bad), null, bad);
  assert.equal(discordApp(`https://discord.com/channels/${'2'.repeat(19)}/${'3'.repeat(19)}`), `discord://-/channels/${'2'.repeat(19)}/${'3'.repeat(19)}`);
  const { id } = targets.save({ kind: 'webhook', name: 'ДВВ', url: hook, on: true });
  assert.doesNotMatch(JSON.stringify([targets.list(), store.data]), /webhooks/);
  targets.save({ id, kind: 'webhook', name: 'ДВВ 2', url: '', on: true });
  assert.equal(targets.webhook(id), hook);
  assert.throws(() => targets.save({ kind: 'forum', name: 'а', url: 'javascript:alert(1)' }), /https/);
  assert.throws(() => targets.save({ kind: 'discord', name: 'а', url: 'https://discord.com/app' }), /посилання на канал/);
  const d = docs.sign({ type: 'prp', input: { org: 'НПУ', text: 'а' } });
  targets.mark(d, id); targets.mark(d, id);
  assert.deepEqual(d.sent.map((x) => x.name), ['ДВВ 2']);
});

test('місце публікації: інший канал лишається після перезапуску', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'femida-')), 'femida.json');
  const vault = { lock: (x) => Buffer.from(x).toString('base64'), open: (x) => Buffer.from(x, 'base64').toString() };
  const hook = (n) => `https://discord.com/api/webhooks/${String(n).repeat(19)}/${'a'.repeat(68)}`;
  const channel = (n) => `https://discord.com/channels/${'2'.repeat(19)}/${String(n).repeat(19)}`;
  const fresh = () => new Targets(new Store(file), vault);
  const places = [['discord', channel(3), channel(4)], ['forum', 'https://forum.ng-gta5.com/forums/411', 'https://portal.example.com/'], ['webhook', hook(1), hook(2)]];
  const ids = places.map(([kind, url]) => fresh().save({ kind, name: 'Старе', url, on: true }).id);
  places.forEach(([kind, , url], i) => fresh().save({ id: ids[i], kind, name: 'Нове', url, on: true }));
  const list = fresh().list();
  assert.deepEqual(list.map((t) => [t.id, t.name]), ids.map((id) => [id, 'Нове']));
  assert.deepEqual(list.slice(0, 2).map((t) => t.url), [channel(4), 'https://portal.example.com/']);
  assert.equal(fresh().webhook(ids[2]), hook(2));
});

test('надсилання в Discord: порції, тема, повтор, помилки', async () => {
  const sheet = (n, size = 10) => Array.from({ length: n }, (_, i) => ({ name: `${i}.png`, data: Buffer.alloc(size) }));
  assert.deepEqual(batches(sheet(23)).map((x) => x.length), [10, 10, 3]);
  assert.deepEqual(batches(sheet(3, 5e6)).map((x) => x.length), [1, 1, 1]);
  const seen = [];
  const replies = [[429, { retry_after: 0 }], [200, { channel_id: '77' }], [200, {}], [404, { code: 10015 }]];
  const { send } = createSender(async (url, init) => {
    seen.push([url, JSON.parse(init.body.get('payload_json')), [...init.body.keys()].length - 1]);
    const [status, body] = replies.shift();
    return new Response(JSON.stringify(body), { status });
  });
  await send('https://discord.com/api/webhooks/1/a', { text: 'Текст', name: 'Discord Юрій', thread: 'Тема', files: sheet(12) });
  assert.deepEqual(seen.map((x) => x[2]), [10, 10, 2]);
  assert.deepEqual([seen[1][1].username, seen[1][1].thread_name, seen[2][1].thread_name, seen[2][1].content], ['Юрій', 'Тема', undefined, '']);
  assert.match(seen[2][0], /thread_id=77/);
  await assert.rejects(send('https://discord.com/api/webhooks/1/a', { text: '', name: 'а', thread: '', files: sheet(1) }), /вебхук видалено/);
  await assert.rejects(send('https://discord.com/api/webhooks/1/a', { text: 'а'.repeat(2001), name: 'а', thread: '', files: sheet(1) }), /задовгий/);
});

test('розташування на аркуші: межі, сміття, посилання, зразок', () => {
  for (const bad of [null, [], 'x', {}, { items: { arms: {} }, extra: [{ id: '<b>' }], add: 'a' }]) assert.equal(cleanLayout(bad), null);
  const l = cleanLayout({ items: { arms: { dx: 1e9, dy: 5.004, evil: 1 }, p1: { text: 'а', was: 'б' }, 'x"y': { dx: 1 }, ttl: { text: 'Нова', was: 'Стара', bold: true, color: 'red' } }, extra: [{ id: 'x1', page: 0, x: 5, y: 6, text: 'Напис' }], add: 2 });
  assert.deepEqual(l.items, { arms: { dx: 900, dy: 5 }, p1: { text: 'а', was: 'б' }, ttl: { bold: true, text: 'Нова', was: 'Стара' } });
  assert.deepEqual(templateOf(l), { items: { arms: { dx: 900, dy: 5 }, ttl: { bold: true } }, extra: l.extra, add: 0 });

  const { store, docs } = setup('pros');
  const d = docs.sign({ type: 'prp', input: { org: 'НПУ', text: 'а' }, options: { layout: { items: { ttl: { text: 'Див. https://x.test/a', was: 'т' } } } } });
  assert.doesNotMatch(JSON.stringify(d.layout), /https/);
  docs.saveLayout(d.id, { items: { arms: { dx: 3 } } }, []);
  assert.deepEqual(docs.view(d.id).layout.items, { arms: { dx: 3 } });
  docs.saveTemplate('prp', d.layout);
  store.replace(JSON.parse(JSON.stringify(store.data)));
  assert.deepEqual(docs.templates().prp.items, { arms: { dx: 3 } });
  assert.equal(docs.saveTemplate('prp', null), false);
  assert.deepEqual(docs.templates(), {});
});

test('заплановане: час, пропуск, немає зв’язку, анулювання, перезапуск', async () => {
  const { store, docs } = setup('pros');
  const hook = store.insert('targets', { side: 'ogp', kind: 'webhook', name: 'ДВВ', types: [] });
  const forum = store.insert('targets', { side: 'ogp', kind: 'forum', name: 'Форум', types: [] });
  const doc = docs.sign({ type: 'prp', input: { org: 'НПУ', text: 'а' } });
  const sent = [];
  const told = [];
  let error = null;
  const make = () => new Scheduler(store, { send: async (j) => { if (error) throw error; sent.push(j.text); }, notify: (t) => told.push(t), changed: () => {} });
  const s = make();
  const real = Date.now;
  let t = NOW;
  Date.now = () => t;
  try {
    const add = (target, min, text = 'т') => s.add({ doc: doc.id, target: target.id, text, thread: '', at: NOW + min * 60000 });
    assert.throws(() => add(hook, -5), /минув/);
    add(hook, 5, 'перший');
    add(hook, 10, 'другий');
    add(forum, 10);
    assert.equal(s.pending().length, 2);
    await s.tick();
    assert.deepEqual(sent, []);
    t = NOW + 11 * 60000;
    await s.tick(); await s.tick();
    assert.deepEqual([sent, told, s.list().map((j) => j.state)], [['другий'], ['Надіслано', 'Час публікувати'], ['remind']]);
    s.settle(doc.id, forum.id);
    // Без інтернету — ще спроби, а за 15 хвилин рішення за людиною
    add(hook, 20);
    error = Object.assign(new Error('Немає зв’язку'), { offline: true });
    t = NOW + 21 * 60000;
    await s.tick();
    assert.equal(s.list()[0].state, 'wait');
    t = NOW + 36 * 60000;
    await s.tick();
    assert.deepEqual([s.list()[0].state, s.list()[0].error], ['missed', 'Немає зв’язку']);
    // Відмова Discord не повторюється
    error = new Error('Відмова');
    s.now(s.list()[0].id);
    await new Promise((r) => { setImmediate(r); });
    assert.equal(s.list()[0].state, 'failed');
    error = null;
    s.move(s.list()[0].id, t + 60000);
    docs.annul(doc.id, 'Помилка в тексті');
    t += 120000;
    await s.tick();
    assert.match(s.list()[0].error, /анульовано/);
    s.jobs()[0].state = 'sending';
    assert.match(make().list()[0].error, /Перевірте канал/);
    s.jobs()[0].state = 'failed';
    s.forget('target', hook.id);
    assert.deepEqual([s.list(), sent.length], [[], 1]);
  } finally { Date.now = real; }
});

test('вхід через Discord: вибір каналу, чужа відповідь, скасування', async () => {
  const hook = `https://discord.com/api/webhooks/${'1'.repeat(19)}/${'a'.repeat(68)}`;
  const calls = [];
  const request = async (url, init) => {
    calls.push([url.split('/v10')[1], Object.fromEntries(new URLSearchParams(init.body))]);
    return Response.json(url.endsWith('/token') ? { access_token: 'ключ', webhook: { url: hook } } : { id: '5', username: 'yurii', global_name: 'Юрій', avatar: 'abc' });
  };
  let page = null;
  const visit = (query) => async (url) => {
    page = new URL(url).searchParams;
    const back = page.get('redirect_uri');
    assert.equal((await fetch(`${back}?code=x&state=чужий`)).status, 404);
    fetch(`${back}?${query}&state=${page.get('state')}`).catch(() => {});
  };
  const r = await createLogin({ clientId: '9', request, open: visit('code=abc'), host: fakeOAuth() }).channel();
  assert.deepEqual(r, { url: hook, author: 'Юрій', avatar: 'https://cdn.discordapp.com/avatars/5/abc.png?size=256' });
  assert.deepEqual(calls.map((x) => x[0]), ['/oauth2/token', '/users/@me', '/oauth2/token/revoke']);
  assert.equal(calls[0][1].code, 'abc');
  assert.equal(require('crypto').createHash('sha256').update(calls[0][1].code_verifier).digest('base64url'), page.get('code_challenge'));
  await assert.rejects(createLogin({ clientId: '9', request, open: visit('error=access_denied'), host: fakeOAuth() }).channel(), /скасовано/);
  // Друге натискання скасовує перше
  let opened = 0;
  const { channel: login } = createLogin({ clientId: '9', request, host: fakeOAuth(), open: async (url) => { opened += 1; if (opened === 2) await visit('error=access_denied')(url); } });
  const first = assert.rejects(login(), /не завершено/);
  await new Promise((ok) => { setTimeout(ok, 100); });
  await assert.rejects(login(), /скасовано/);
  await first;
  await assert.rejects(createLogin({ clientId: '', request }).channel(), /вимкнено/);
});

test('перевірка нумерації: пропуски, повтори, номери понад «Наступний»', () => {
  const { store, docs } = setup('pros');
  const sign = (regNo) => docs.sign({ type: 'prp', input: { org: 'НПУ', text: 'а' }, options: regNo ? { regNo } : {}, force: true });
  assert.deepEqual(docs.numberingIssues(), []);
  sign(); sign(); sign();
  assert.deepEqual(docs.numberingIssues(), []);
  const five = sign('ПРП-005');
  sign('ПРП-007');
  assert.equal(docs.numberingIssues()[0].text, 'ПРП: пропущено номери 4, 6');
  // Номер, якого не розібрати, не рахується; повтор — рахується
  sign('Б/Н');
  sign('ПРП-7');
  assert.equal(docs.numberingIssues()[0].text, 'ПРП: пропущено номери 4, 6; номер 7 повторюється');
  // Лічильник відстав (номер вписали вручну меншим) — уже є номери, що зіткнуться
  store.data.counters[docs.counterKey('ПРП')] = 4;
  assert.deepEqual(docs.numberingIssues()[0].above, [5, 7]);
  assert.match(docs.numberingIssues()[0].text, /номери 5, 7 уже є, а наступним стоїть 5$/);
  docs.saveNumbering([{ label: 'ПРП', pre: 'ПРП-', next: '008', post: '' }]);
  // Ручна зміна номера закриває пропуск
  docs.renumber(five.id, 'ПРП-004');
  docs.renumber(docs.list().find((d) => d.regNo === 'ПРП-7').id, 'ПРП-006', true);
  assert.equal(docs.numberingIssues()[0].text, 'ПРП: пропущено номер 5');
  // Свій вигляд номера: старі номери іншого вигляду не заважають, довгий список скорочується
  docs.saveNumbering([{ label: 'ПРП', pre: '00-', next: '10', post: '/2026' }]);
  for (const n of [10, 12, 14, 16, 18, 20, 22, 24, 30]) sign(`00-${n}/2026`);
  const [r] = docs.numberingIssues();
  assert.equal(r.gaps.length, 8);
  assert.equal(r.text, 'ПРП: пропущено номери 11, 13, 15, 17, 19 і ще 3');
  // Інший орган — свій журнал
  store.data.settings.side = 'gov';
  Object.assign(store.data.settings.profiles.gov, { name: 'Тест', position: 'kau' });
  assert.deepEqual(docs.numberingIssues(), []);
});

test('перевірка нумерації: після початку нумерації спочатку старі номери не заважають', () => {
  const { store, docs } = setup('pros');
  const sign = (regNo) => docs.sign({ type: 'prp', input: { org: 'НПУ', text: 'а' }, options: regNo ? { regNo } : {}, force: true });
  const old = [sign(), sign(), sign(), sign('ПРП-006')];
  // Збереження таблиці без зміни «Наступного» нічого не перезапускає
  docs.saveNumbering([{ label: 'ПРП', pre: 'ПРП-', next: '007', post: '' }]);
  assert.equal(docs.rule('ПРП').since, undefined);
  assert.equal(docs.numberingIssues()[0].text, 'ПРП: пропущено номери 4, 5');
  // Новий рік: знову з 1
  docs.saveNumbering([{ label: 'ПРП', pre: 'ПРП-', next: '001', post: '' }]);
  const since = docs.rule('ПРП').since;
  assert.ok(since > 0);
  for (const d of old) store.get('docs', d.id).publishedAt = since - 1000;
  assert.deepEqual(docs.numberingIssues(), []);
  sign(); sign();
  assert.deepEqual(docs.numberingIssues(), [], 'повтори зі старими номерами не рахуються');
  sign('ПРП-005');
  assert.equal(docs.numberingIssues()[0].text, 'ПРП: пропущено номери 3, 4');
  // Наступні збереження таблиці межу не зсувають, а дані після перезапуску її пам’ятають
  docs.saveNumbering([{ label: 'ПРП', pre: 'ПРП-', next: '006', post: '' }]);
  assert.equal(docs.rule('ПРП').since, since);
  const again = new Store();
  again.replace(JSON.parse(JSON.stringify(store.data)));
  assert.equal(again.data.numbering[docs.counterKey('ПРП')].since, since);
});

test('«Сьогодні»: строки документів і справ', () => {
  const H = 3600e3;
  const p = setup('pros');
  const zap = (hours) => p.docs.sign({ type: 'zap', input: { org: 'НПУ', hours, text: 'а' } });
  const soon = zap(5);
  zap(48);
  const done = zap(2);
  p.docs.setDone(done.id, true);
  const late = zap(1);
  late.due = NOW - H;
  p.docs.annul(zap(3).id, 'Помилка в тексті');
  p.store.data.pcases = [
    { id: 'q1', no: '', title: 'Матеріали НПУ', status: 'review', receivedAt: NOW - 40 * H, docs: [] },
    { id: 'q2', no: '', title: 'Стара', status: 'review', receivedAt: NOW - 50 * H, docs: [] },
    { id: 'q3', no: '', title: 'Свіжа', status: 'review', receivedAt: NOW - H, docs: [] },
    { id: 'q4', no: '', title: 'Передана', status: 'court', receivedAt: NOW - 50 * H, docs: [] },
  ];
  assert.deepEqual(p.docs.today().map((r) => [r.kind, r.id, r.late]), [['pcase', 'q2', true], ['doc', late.id, true], ['doc', soon.id, false], ['pcase', 'q1', false]]);
  assert.equal(p.docs.today()[2].no, soon.regNo);

  const j = setup('judge');
  Object.assign(j.store.get('cases', 'c1'), { status: 'no_motion', noMotionUntil: NOW - H });
  Object.assign(j.store.get('cases', 'c3'), { status: 'decided', appealUntil: NOW + 30 * H });
  j.store.data.cases.push({ id: 'c4', title: 'Минуле засідання', status: 'hearing', hearing: { at: NOW - H }, docs: [] });
  const rows = j.docs.today();
  assert.deepEqual(rows.map((r) => [r.id, r.what, r.late]), [['c1', 'строк усунення недоліків', true], ['c2', 'засідання', false]]);
  assert.equal(rows[1].event, true);
  // Прокуратура не бачить судових справ, Уряд — жодних
  assert.ok(p.docs.today().every((r) => r.kind !== 'case'));
});

test('довгий текст у полях не обрізається', () => {
  const { F, normalize } = require('../src/engine/fields');
  const long = `${'Абзац тексту. '.repeat(20000)}кінець`;
  const out = normalize([F.area('text', 'Текст', { req: true }), F.text('basis', 'Підстава')], { text: long, basis: long }, {});
  assert.equal(out.text, long);
  assert.equal(out.basis, long);
  assert.equal(cleanLayout({ extra: [{ id: 'x1', text: long }] }).extra[0].text, long);
});

test('довгий текст доходить до документа повністю', () => {
  const { docs } = setup('judge');
  const descr = `${'Обставини справи. '.repeat(5000)}кінець`;
  const d = docs.sign({ type: 'ukh', input: { kind: 'close', case: 'c1', descr, motive: 'б' } });
  assert.ok(d.body.some((x) => x.includes(descr)));
  const body = `${'Ручний абзац. '.repeat(5000)}кінець`;
  const own = docs.sign({ type: 'ukh', input: { kind: 'close', case: 'c1', descr: 'а', motive: 'б' }, options: { override: { on: true, title: 'Своя', body } } });
  assert.deepEqual(own.body, [body]);
});
