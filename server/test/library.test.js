// Сервер бібліотеки: справжній server/src/library.js, база в пам’яті. Запуск: node --test "server/test/*.test.js" або npm test у server/
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeServer, fakeLimit, doc } from './fake.js';

const DAY = 24 * 3600e3;
const ids = (r) => r.body.items.map((x) => x.id);

test('вхід через Discord і перевірка сесії', async (t) => {
  const s = fakeServer(t);
  const boss = await s.post('/login', { token: 'token-1-boss' });
  assert.equal(boss.status, 200);
  assert.deepEqual([boss.body.author, boss.body.owner], ['boss', true]);
  const ann = await s.login(2, 'ann');
  assert.equal((await s.get('/mine', ann)).body.owner, false);
  // Ідентифікатор Discord не зберігається й не потрапляє в сесію
  assert.doesNotMatch(ann, /^2\./);

  assert.equal((await s.post('/login', { token: 'token-666-x' })).status, 401, 'ключ іншого застосунку');
  assert.equal((await s.post('/login', { token: 'зле' })).status, 400);
  assert.equal((await s.post('/login', { token: 'token-unknown' })).status, 401);
  assert.equal((await s.get('/mine')).status, 401);
  assert.equal((await s.get('/mine', 'abc')).status, 401);
  // Підробка: інше ім’я чи строк із тим самим підписом
  const [who, until, name, sig] = ann.split('.');
  assert.equal((await s.get('/mine', [who, until, 'boss', sig].join('.'))).status, 401);
  assert.equal((await s.get('/mine', [who, String(Number(until) + 1), name, sig].join('.'))).status, 401);
  assert.equal((await s.get('/mine', [who, until, name, sig.replace(/^./, (c) => (c === '0' ? '1' : '0'))].join('.'))).status, 401);
  // Інший ключ сервера — інші підписи
  s.env.SESSION_KEY = 'інший';
  assert.equal((await s.get('/mine', ann)).status, 401);
  s.env.SESSION_KEY = 'test';
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 61 * DAY);
  assert.match((await s.get('/mine', ann)).body.error, /Увійдіть/);
});

test('Discord не відповідає: дві повторні спроби, тоді 503', async (t) => {
  const s = fakeServer(t);
  const r = await s.post('/login', { token: 'token-down' });
  assert.equal(r.status, 503);
  assert.equal(s.discord.length, 3);
});

test('поділитися: перевірка полів, розмір, повтор, межі за добу', async (t) => {
  const s = fakeServer(t);
  const ann = await s.login(2, 'ann');
  const boss = await s.login(1, 'boss');
  assert.equal((await s.post('/share', doc(1))).status, 401);
  assert.match((await s.post('/share', doc(1, { title: 'Так' }), ann)).body.error, /від 5 літер/);
  assert.match((await s.post('/share', doc(1, { type: 'не так!' }), ann)).body.error, /пошкоджено/);
  assert.match((await s.post('/share', doc(1, { payload: { input: 'текст' } }), ann)).body.error, /пошкоджено/);
  assert.match((await s.post('/share', doc(1, { payload: { input: { text: 'а'.repeat(201000) } } }), ann)).body.error, /завеликий/);
  const huge = await s.call('POST', '/share', { raw: JSON.stringify(doc(1, { note: 'а'.repeat(460000) })), key: ann });
  assert.equal(huge.status, 413);
  assert.equal((await s.call('POST', '/share', { raw: '[1]', key: ann })).status, 400);
  assert.equal((await s.call('POST', '/share', { raw: '{зле', key: ann })).status, 400);

  const a = await s.post('/share', { ...doc(1), label: 'ЗЛЕ1', anonymous: true, title: '  Зразок\u00001\u202e ' }, ann);
  assert.equal(a.body.status, 'published');
  const row = s.row(a.body.id);
  assert.deepEqual([row.title, row.label, row.shown, row.author], ['Зразок 1', '', 0, 'ann']);
  assert.equal((await s.get('/list')).body.items[0].author, '', 'ім’я анонімного автора не видно');
  const dup = await s.post('/share', doc(1), boss);
  assert.deepEqual([dup.status, dup.body.error], [409, 'Такий самий зразок уже є в бібліотеці.']);

  // Межа на людину рахує й відхилені
  s.reviewer = async () => ({ verdict: 'reject', reason: 'Ні' });
  for (let n = 2; n <= 10; n += 1) assert.equal((await s.post('/share', doc(n), ann)).status, 200);
  const over = await s.post('/share', doc(11), ann);
  assert.deepEqual([over.status, /За добу можна надіслати 10/.test(over.body.error)], [429, true]);
  // Відхилений текст не зберігається, тож його можна надіслати знову назавтра
  assert.equal(s.row((await s.get('/mine', ann)).body.items.find((x) => x.title === 'Зразок 2').id).payload, '{}');
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + DAY + 1000);
  assert.equal((await s.post('/share', doc(2), ann)).status, 200);

  // Власник не має особистої межі, але спільна — для всіх
  s.reviewer = async () => ({ verdict: 'publish', reason: '' });
  for (let n = 0; n < 148; n += 1) s.seed({ at: now + DAY });
  assert.equal((await s.post('/share', doc(20), boss)).status, 200);
  assert.equal((await s.post('/share', doc(21), boss)).status, 429);
});

test('рішення перевірки: publish, reject, hold, черга й tidy', async (t) => {
  let seen = null;
  const s = fakeServer(t);
  const ann = await s.login(2, 'ann');
  s.reviewer = async (x) => { seen = x; return { verdict: 'reject', reason: 'Приберіть ім’я.' }; };
  const r = await s.post('/share', { ...doc(1), anonymous: true }, ann);
  assert.deepEqual([r.body.status, r.body.reason], ['rejected', 'Приберіть ім’я.']);
  assert.deepEqual([seen.author, seen.payload.input.text], ['', 'Текст 1'], 'перевірка бачить те саме, що інші');
  assert.equal(s.row(r.body.id).payload, '{}');

  s.reviewer = async () => ({ verdict: 'hold', reason: 'Сумнів' });
  const h = await s.post('/share', doc(2), ann);
  assert.deepEqual([h.body.status, h.body.reason], ['hold', '']);
  assert.equal(s.row(h.body.id).reason, 'Сумнів');

  s.reviewer = async () => { throw new Error('кредити скінчилися'); };
  const q = await s.post('/share', doc(3), ann);
  assert.equal(q.body.status, 'queue');
  assert.equal((await s.get('/list')).body.items.length, 0);
  const mine = (await s.get('/mine', ann)).body.items;
  assert.deepEqual(mine.map((x) => [x.title, x.status, x.reason]), [['Зразок 3', 'queue', ''], ['Зразок 2', 'hold', ''], ['Зразок 1', 'rejected', 'Приберіть ім’я.']]);

  // Черга чекає дві хвилини після останньої спроби
  s.reviewer = async () => ({ verdict: 'publish', reason: '' });
  await s.tidy();
  assert.equal(s.row(q.body.id).status, 'queue');
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 3 * 60000);
  await s.tidy();
  assert.equal(s.row(q.body.id).status, 'published');
  // Автор прибрав зразок, поки той чекав: перевірка його не повертає
  s.reviewer = async () => { throw new Error('ні'); };
  const w = await s.post('/share', doc(4), ann);
  await s.post('/remove', { id: w.body.id }, ann);
  s.reviewer = async () => ({ verdict: 'publish', reason: '' });
  t.mock.method(Date, 'now', () => now + 10 * 60000);
  await s.tidy();
  assert.equal(s.row(w.body.id).status, 'gone');
  // Через тиждень відхилене й прибране зникає з бази
  t.mock.method(Date, 'now', () => now + 8 * DAY);
  await s.tidy();
  assert.equal(s.row(r.body.id), undefined);
  assert.equal(s.row(w.body.id), undefined);
  assert.ok(s.row(q.body.id));
});

test('скарги: три від різних людей ховають зразок, схвалене власником лишається', async (t) => {
  const s = fakeServer(t);
  const ann = await s.login(2, 'ann');
  const boss = await s.login(1, 'boss');
  const a = (await s.post('/share', doc(1), ann)).body.id;
  const b = (await s.post('/share', doc(2), ann)).body.id;
  const [u3, u4, u5] = [await s.login(3), await s.login(4), await s.login(5)];
  assert.equal((await s.post('/report', { id: a, reason: 'Погано складено' })).status, 401);
  assert.match((await s.post('/report', { id: a, reason: 'ні' }, u3)).body.error, /Напишіть/);
  assert.equal((await s.post('/report', { id: crypto.randomUUID(), reason: 'Погано складено' }, u3)).status, 404);
  // Повторна скарга від тієї ж людини не рахується
  for (const u of [u3, u3, u4]) assert.equal((await s.post('/report', { id: a, reason: 'Погано складено' }, u)).status, 200);
  assert.ok(ids(await s.get('/list')).includes(a));
  await s.post('/report', { id: a, reason: 'Погано складено' }, u5);
  assert.equal(ids(await s.get('/list')).includes(a), false);
  assert.equal(s.row(a).status, 'hold');
  assert.equal((await s.post('/report', { id: a, reason: 'Ще раз погано' }, u3)).status, 404);
  const desk = (await s.get('/desk', boss)).body;
  assert.deepEqual(desk.items.map((x) => [x.id, x.reason, x.reports.length]), [[a, 'Скарги', 3]]);

  await s.post('/decide', { id: b, action: 'keep' }, boss);
  for (const u of [u3, u4, u5]) await s.post('/report', { id: b, reason: 'Погано складено' }, u);
  assert.ok(ids(await s.get('/list')).includes(b), 'схвалене не ховається');
  assert.ok((await s.get('/desk', boss)).body.items.some((x) => x.id === b), 'але скарги видно власникові');
});

test('власник: лишити, прибрати, заблокувати, розблокувати', async (t) => {
  const s = fakeServer(t);
  const ann = await s.login(2, 'ann');
  const boss = await s.login(1, 'boss');
  const u3 = await s.login(3);
  s.reviewer = async () => ({ verdict: 'hold', reason: 'Сумнів' });
  const h = (await s.post('/share', doc(1), ann)).body.id;
  s.reviewer = async () => ({ verdict: 'publish', reason: '' });
  const p = (await s.post('/share', doc(2), ann)).body.id;
  const own = (await s.post('/share', doc(3), boss)).body.id;

  for (const [m, path] of [['GET', '/desk'], ['POST', '/decide']]) {
    assert.equal((await s.call(m, path, { key: ann, body: m === 'POST' ? { id: h, action: 'keep' } : undefined })).status, 403);
  }
  assert.equal((await s.post('/decide', { id: h, action: 'keep' })).status, 401);
  assert.match((await s.post('/decide', { id: h, action: 'зле' }, boss)).body.error, /Невідома/);
  assert.equal((await s.post('/decide', { id: crypto.randomUUID(), action: 'keep' }, boss)).status, 404);
  assert.deepEqual((await s.get('/desk', boss)).body.items.map((x) => x.id), [h]);

  await s.post('/decide', { id: h, action: 'keep' }, boss);
  assert.deepEqual([s.row(h).status, s.row(h).approved, s.row(h).reason], ['published', 1, '']);
  await s.post('/decide', { id: h, action: 'remove' }, boss);
  assert.deepEqual([s.row(h).status, s.row(h).payload], ['rejected', '{}']);
  assert.equal((await s.get('/mine', ann)).body.items.find((x) => x.id === h).reason, 'Прибрав власник бібліотеки.');

  assert.match((await s.post('/decide', { id: own, action: 'block' }, boss)).body.error, /власний/);
  await s.post('/vote', { id: p, on: true }, u3);
  await s.post('/vote', { id: own, on: true }, ann);
  await s.post('/decide', { id: p, action: 'block' }, boss);
  assert.equal(s.row(p).status, 'gone');
  assert.deepEqual(ids(await s.get('/list')), [own]);
  assert.equal((await s.get('/list')).body.items[0].useful, 0, 'голоси заблокованого зникли');
  for (const [path, body] of [['/share', doc(4)], ['/report', { id: own, reason: 'Погано складено' }], ['/vote', { id: own, on: true }]]) {
    assert.match((await s.post(path, body, ann)).body.error, /закрив/, path);
  }
  // Переглядати й прибирати своє заблокованому можна
  assert.equal((await s.get('/mine', ann)).status, 200);
  const [{ who, author }] = (await s.get('/desk', boss)).body.blocked;
  assert.equal(author, 'ann');
  await s.post('/decide', { action: 'unblock', who }, boss);
  assert.equal((await s.post('/share', doc(4), ann)).body.status, 'published');
});

test('мої зразки й прибирання свого', async (t) => {
  const s = fakeServer(t);
  const ann = await s.login(2, 'ann');
  const u3 = await s.login(3);
  const a = (await s.post('/share', doc(1), ann)).body.id;
  const b = (await s.post('/share', doc(2), ann)).body.id;
  await s.post('/share', doc(3), u3);
  await s.call('POST', '/take', { body: { id: a }, headers: { 'cf-connecting-ip': '198.51.100.1' } });
  await s.call('POST', '/take', { body: { id: a }, headers: { 'cf-connecting-ip': '198.51.100.2' } });
  await s.post('/vote', { id: a, on: true }, u3);
  const mine = (await s.get('/mine', ann)).body;
  assert.deepEqual([mine.author, mine.owner], ['ann', false]);
  assert.deepEqual(mine.items.map((x) => [x.id, x.taken, x.useful]), [[b, 0, 0], [a, 2, 1]]);
  assert.equal('payload' in mine.items[0] || 'who' in mine.items[0], false);
  assert.match((await s.post('/remove', { id: a }, u3)).body.error, /не ваш/);
  await s.post('/remove', { id: a }, ann);
  assert.deepEqual(ids(await s.get('/mine', ann)), [b]);
  assert.equal(s.env.DB.db.prepare('SELECT COUNT(*) AS n FROM votes').get().n, 0);
  assert.equal(s.env.DB.db.prepare('SELECT COUNT(*) AS n FROM useful').get().n, 0);
});

test('«Взяли»: раз на добу від людини, адреси не зберігаються, tidy прибирає старе', async (t) => {
  const s = fakeServer(t);
  const ann = await s.login(2, 'ann');
  const u3 = await s.login(3);
  const a = (await s.post('/share', doc(1), ann)).body.id;
  const from = (ip, key) => s.call('POST', '/take', { body: { id: a }, key, headers: { 'cf-connecting-ip': ip } });
  await from('203.0.113.7');
  await from('203.0.113.7');
  assert.equal(s.row(a).taken, 1, 'та сама адреса за добу — один раз');
  await from('203.0.113.8');
  assert.equal(s.row(a).taken, 2);
  // Після входу рахується людина, а не адреса
  await from('203.0.113.9', u3);
  await from('203.0.113.10', u3);
  assert.equal(s.row(a).taken, 3);
  const rows = s.env.DB.db.prepare('SELECT * FROM takes').all();
  assert.equal(rows.length, 3);
  assert.doesNotMatch(JSON.stringify(rows), /203\.0\.113/, 'самих адрес у базі немає');
  assert.ok(rows.every((x) => /^[0-9a-f]{32}$/.test(x.who)));
  // Невідомий зразок не додає рядків
  await s.post('/take', { id: crypto.randomUUID() });
  assert.equal(s.env.DB.db.prepare('SELECT COUNT(*) AS n FROM takes').get().n, 3);
  // Наступна доба — можна знову; позавчорашні рядки tidy видаляє
  s.env.DB.db.prepare("UPDATE takes SET day = '2000-01-01'").run();
  await from('203.0.113.7');
  assert.equal(s.row(a).taken, 4);
  await s.tidy();
  assert.equal(s.env.DB.db.prepare('SELECT COUNT(*) AS n FROM takes').get().n, 1);
});

test('хто бачить зразок', async (t) => {
  const s = fakeServer(t);
  const ann = await s.login(2, 'ann');
  const boss = await s.login(1, 'boss');
  const u3 = await s.login(3);
  const p = (await s.post('/share', doc(1), ann)).body.id;
  s.reviewer = async () => ({ verdict: 'hold', reason: 'Сумнів' });
  const h = (await s.post('/share', doc(2), ann)).body.id;
  s.reviewer = async () => { throw new Error('ні'); };
  const q = (await s.post('/share', doc(3), ann)).body.id;

  const open = await s.get(`/item/${p}`);
  assert.deepEqual(open.body.payload, doc(1).payload);
  assert.equal('who' in open.body || 'status' in open.body || 'hash' in open.body, false);
  assert.equal(open.headers.get('cache-control'), 'no-store');
  // Застарілий вхід не заважає взяти опублікований зразок
  assert.equal((await s.get(`/item/${p}`, 'broken')).status, 200);
  for (const id of [h, q]) {
    assert.equal((await s.get(`/item/${id}`)).status, 401);
    assert.equal((await s.get(`/item/${id}`, u3)).status, 404);
    assert.equal((await s.get(`/item/${id}`, ann)).body.title.startsWith('Зразок'), true);
    assert.equal((await s.get(`/item/${id}`, boss)).status, 200);
  }
  await s.post('/remove', { id: p }, ann);
  assert.equal((await s.get(`/item/${p}`)).status, 404);
  assert.equal((await s.get('/item/зле')).status, 404);
  assert.equal((await s.get('/nothing')).status, 404);
  await s.post('/take', { id: h });
  assert.equal(s.row(h).taken, 0, 'неопубліковане не береться');
});

test('«Корисно»: голос від людини, без власних, у списку й зразку', async (t) => {
  const s = fakeServer(t);
  const ann = await s.login(2, 'ann');
  const [u3, u4] = [await s.login(3), await s.login(4)];
  const a = (await s.post('/share', doc(1), ann)).body.id;
  assert.equal((await s.post('/vote', { id: a, on: true })).status, 401);
  assert.match((await s.post('/vote', { id: a, on: true }, ann)).body.error, /Свій/);
  assert.equal((await s.post('/vote', { id: crypto.randomUUID(), on: true }, u3)).status, 404);
  assert.deepEqual((await s.post('/vote', { id: a, on: true }, u3)).body, { on: true, useful: 1 });
  assert.deepEqual((await s.post('/vote', { id: a, on: true }, u3)).body, { on: true, useful: 1 }, 'повторний голос не рахується');
  assert.deepEqual((await s.post('/vote', { id: a, on: true }, u4)).body, { on: true, useful: 2 });
  assert.equal((await s.get('/list')).body.items[0].useful, 2);
  assert.deepEqual([(await s.get(`/item/${a}`)).body.useful, (await s.get(`/item/${a}`)).body.voted], [2, false]);
  assert.equal((await s.get(`/item/${a}`, u3)).body.voted, true);
  assert.deepEqual((await s.post('/vote', { id: a, on: false }, u3)).body, { on: false, useful: 1 });
  assert.deepEqual((await s.post('/vote', { id: a, on: false }, u3)).body, { on: false, useful: 1 });
  assert.equal((await s.get(`/item/${a}`, u3)).body.voted, false);
  assert.deepEqual(s.env.DB.db.prepare('SELECT item, n FROM useful').all().map((x) => ({ ...x })), [{ item: a, n: 1 }], 'лічильник іде разом із голосами');
  // Зняти голос можна й тоді, коли зразок уже не в бібліотеці
  s.env.DB.db.prepare("UPDATE items SET status = 'hold' WHERE id = ?").run(a);
  assert.equal((await s.post('/vote', { id: a, on: true }, u3)).status, 404, 'новий голос — лише за опублікований');
  assert.deepEqual((await s.post('/vote', { id: a, on: false }, u4)).body, { on: false, useful: 0 });
  assert.equal(s.env.DB.db.prepare('SELECT COUNT(*) AS n FROM useful').get().n, 0, 'без голосів рядка лічильника немає');
  // Голоси зразка, якого вже немає в базі, прибирає tidy
  s.env.DB.db.prepare("UPDATE items SET status = 'published' WHERE id = ?").run(a);
  await s.post('/vote', { id: a, on: true }, u3);
  s.env.DB.db.prepare('DELETE FROM items WHERE id = ?').run(a);
  await s.tidy();
  assert.deepEqual([s.env.DB.db.prepare('SELECT COUNT(*) AS n FROM votes').get().n, s.env.DB.db.prepare('SELECT COUNT(*) AS n FROM useful').get().n], [0, 0]);
});

test('«Корисно»: блокування автора перераховує лічильники чужих зразків', async (t) => {
  const s = fakeServer(t);
  const ann = await s.login(2, 'ann');
  const boss = await s.login(1, 'boss');
  const [u3, u4] = [await s.login(3), await s.login(4)];
  const a = (await s.post('/share', doc(1), ann)).body.id;
  const b = (await s.post('/share', doc(2), u3)).body.id;
  await s.post('/vote', { id: a, on: true }, u4);
  await s.post('/vote', { id: b, on: true }, u4);
  await s.post('/vote', { id: b, on: true }, ann);
  assert.equal((await s.get(`/item/${b}`)).body.useful, 2);
  assert.equal((await s.post('/decide', { id: a, action: 'block' }, boss)).status, 200);
  assert.equal((await s.get(`/item/${b}`)).body.useful, 1);
  assert.deepEqual(s.env.DB.db.prepare('SELECT item, n FROM useful').all().map((x) => ({ ...x })), [{ item: b, n: 1 }]);
});

test('список: до 90 видів у фільтрі, у D1 — до 100 параметрів', async (t) => {
  const s = fakeServer(t);
  s.seed({ type: 't5' });
  const types = (n) => Array.from({ length: n }, (_, i) => `t${i}`).join(',');
  const ok = await s.get(`/list?${new URLSearchParams({ type: types(90), label: 'НАК', since: '1', sort: 'useful', after: `0.1.${crypto.randomUUID()}` })}`);
  assert.equal(ok.status, 200, ok.body.error);
  assert.equal((await s.get(`/list?type=${types(90)}`)).body.items.length, 1);
  const many = await s.get(`/list?type=${types(91)}`);
  assert.deepEqual([many.status, many.body.error], [400, 'Забагато видів у фільтрі: до 90.']);
  // Повтори не рахуються
  assert.equal((await s.get(`/list?type=${`${types(90)},${types(90)}`}`)).status, 200);
  // Обставини перевірок поводяться як D1
  assert.throws(() => s.env.DB.prepare('SELECT 1').bind(...Array(101).fill(1)), /too many/);
});

test('список: порядки «популярні» й «нові» йдуть індексом', async (t) => {
  const s = fakeServer(t);
  for (let n = 0; n < 5; n += 1) s.seed({ taken: n });
  // Справжні запити сторінок: план кожного — за індексом, без окремого сортування
  const seen = [];
  const prepare = s.env.DB.prepare;
  s.env.DB.prepare = (sql) => { seen.push(sql); return prepare(sql); };
  const plan = async (query) => {
    seen.length = 0;
    const first = await s.get(`/list?${query}&limit=2`);
    await s.get(`/list?${query}&limit=2&after=${first.body.next}`);
    const sql = seen.filter((x) => x.includes('ORDER BY')).at(-1);
    const args = Array(sql.split('?').length - 1).fill(1);
    return s.env.DB.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args).map((x) => x.detail).join('\n');
  };
  const popular = await plan('sort=popular');
  assert.match(popular, /items_popular/);
  assert.doesNotMatch(popular, /TEMP B-TREE/);
  const fresh = await plan('sort=new');
  assert.match(fresh, /items_new/);
  assert.doesNotMatch(fresh, /TEMP B-TREE/);
});

test('список: без параметрів — як для 1.1.0; сторінки, порядок і фільтри', async (t) => {
  const s = fakeServer(t);
  const now = Date.now();
  const rows = [];
  for (let n = 0; n < 25; n += 1) {
    rows.push(s.seed({ title: `Наказ ${n}`, at: now - n * 1000, taken: n % 5, type: n % 3 ? 'free' : 'post', label: n % 3 ? 'НАК' : 'ПОСТ', note: n === 7 ? 'ПРО ЧЕРГУВАННЯ' : '' }));
  }
  s.seed({ status: 'hold', title: 'Прихований' });
  // Однакові at: порядок не губиться між сторінками
  for (let n = 0; n < 4; n += 1) rows.push(s.seed({ title: `Той самий час ${n}`, at: now - 50000 }));

  const old = await s.get('/list');
  assert.deepEqual(Object.keys(old.body), ['items']);
  assert.equal(old.body.items.length, 29);
  assert.deepEqual(Object.keys(old.body.items[0]), ['id', 'type', 'label', 'title', 'note', 'author', 'taken', 'at', 'useful']);
  assert.ok(old.body.items.every((x, i, xs) => !i || xs[i - 1].at >= x.at));

  const walk = async (query) => {
    const got = [];
    let after = '';
    for (let i = 0; i < 50; i += 1) {
      const r = await s.get(`/list?${new URLSearchParams({ ...query, ...(after ? { after } : {}) })}`);
      assert.equal(r.status, 200, r.body.error);
      assert.ok(r.body.items.length <= Number(query.limit ?? 50));
      got.push(...r.body.items);
      after = r.body.next;
      if (!after) return got;
    }
    throw new Error('сторінки не скінчилися');
  };
  const byNew = await walk({ limit: '4' });
  assert.equal(byNew.length, 29);
  assert.equal(new Set(byNew.map((x) => x.id)).size, 29, 'без повторів');
  assert.deepEqual(byNew.map((x) => x.id), [...rows].sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1)).map((x) => x.id));
  const first = await s.get('/list?limit=4');
  assert.equal(first.body.items.length, 4);
  assert.ok(first.body.next);
  assert.equal((await s.get('/list?sort=new')).body.items.length, 29);
  assert.equal((await s.get('/list?limit=9999')).body.items.length, 29);
  assert.equal((await s.get('/list?limit=5&sort=new')).body.next.split('.').length, 2);

  const popular = await walk({ sort: 'popular', limit: '3' });
  assert.equal(popular.length, 29);
  assert.ok(popular.every((x, i, xs) => !i || xs[i - 1].taken > x.taken || (xs[i - 1].taken === x.taken && xs[i - 1].at >= x.at)));

  const ann = await s.login(2, 'ann');
  const u3 = await s.login(3);
  for (const [x, people] of [[rows[20], [ann, u3]], [rows[10], [ann]]]) for (const k of people) await s.post('/vote', { id: x.id, on: true }, k);
  const useful = await walk({ sort: 'useful', limit: '2' });
  assert.deepEqual(useful.slice(0, 3).map((x) => [x.id, x.useful]), [[rows[20].id, 2], [rows[10].id, 1], [rows[0].id, 0]]);
  assert.equal(useful.length, 29);

  assert.ok((await walk({ type: 'post', limit: '2' })).every((x) => x.type === 'post'));
  assert.equal((await walk({ type: 'post', limit: '2' })).length, 9);
  assert.equal((await walk({ type: 'post,free', limit: '7' })).length, 29);
  assert.equal((await walk({ type: 'інше' })).length, 29, 'невідомий вид ігнорується');
  assert.equal((await walk({ label: 'ПОСТ' })).length, 9);
  assert.equal((await walk({ since: String(now - 10500) })).length, 11);
  // Пошук не зважає на регістр кирилиці й дивиться в опис
  assert.deepEqual((await walk({ q: 'чергуванн' })).map((x) => x.title), ['Наказ 7']);
  assert.deepEqual((await walk({ q: 'НАКАЗ 1', limit: '3' })).map((x) => x.title), ['Наказ 1', ...[10, 11, 12, 13, 14, 15, 16, 17, 18, 19].map((n) => `Наказ ${n}`)]);
  assert.deepEqual((await walk({ q: 'той самий', limit: '1' })).length, 4);
  assert.equal((await walk({ q: 'немає такого' })).length, 0);
  assert.equal((await s.get('/list?q=x')).body.next, '');

  for (const bad of ['1.2', 'abc', `1.2.${rows[0].id}`, `x.${rows[0].id}`]) assert.equal((await s.get(`/list?after=${encodeURIComponent(bad)}`)).status, 400, bad);
  assert.equal((await s.get(`/list?sort=popular&after=${encodeURIComponent(`1.${rows[0].id}`)}`)).status, 400);
});

test('список: пошук переглядає базу частинами й дає курсор далі', async (t) => {
  const s = fakeServer(t);
  const now = Date.now();
  for (let n = 0; n < 2100; n += 1) s.seed({ title: n === 2050 ? 'Рідкісний наказ' : `Звичайний ${n}`, at: now - n });
  const a = await s.get('/list?q=рідкісний');
  assert.deepEqual([a.body.items.length, Boolean(a.body.next)], [0, true]);
  const b = await s.get(`/list?q=рідкісний&after=${a.body.next}`);
  assert.deepEqual([b.body.items.map((x) => x.title), b.body.next], [['Рідкісний наказ'], '']);
});

test('обмеження запитів і збої', async (t) => {
  const limit = fakeLimit(2);
  const s = fakeServer(t, { env: { LIMIT: limit } });
  assert.equal((await s.get('/list')).status, 200);
  assert.equal((await s.get('/list')).status, 200);
  const r = await s.get('/list');
  assert.deepEqual([r.status, r.body.error], [429, 'Забагато запитів. Зачекайте хвилину.']);
  limit.reset();
  // Внутрішня помилка не показує подробиць
  s.env.DB.exec('DROP TABLE useful');
  const e = await s.get('/list');
  assert.deepEqual([e.status, e.body.error], [500, 'Бібліотека тимчасово не працює. Спробуйте пізніше.']);
  delete s.env.SESSION_KEY;
  assert.equal((await s.post('/login', { token: 'token-2-ann' })).status, 500);
});

test('схема повторюється без помилок', async (t) => {
  const s = fakeServer(t);
  const fs = await import('node:fs');
  s.env.DB.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  assert.doesNotMatch(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'), /ALTER|DROP/i);
});

test('звіт про проблему: у Telegram звичайним текстом, без входу, без імені й без збереження', async (t) => {
  const s = fakeServer(t);
  const report = { version: '1.2.0', os: 'Windows 10.0.26100 x64', error: 'Впишіть номер.', text: 'Не зберігається номер.\n\n\n\n<b>Друге</b> *рядок*', contact: 'tg: @ann' };
  const r = await s.post('/problem', report);
  assert.deepEqual([r.status, r.body], [200, {}]);
  assert.deepEqual(s.telegram.urls, ['http://telegram.test/bot123:секрет/sendMessage']);
  const [m] = s.telegram.sent;
  assert.equal(m.chat_id, '42');
  assert.equal(m.parse_mode, undefined, 'без розмітки');
  // Спершу рядки сервера, далі рамка й текст людини (кожен рядок позначено), контакт — останнім
  assert.equal(m.text, [
    'Феміда NG 1.2.0 · Windows 10.0.26100 x64', 'Помилка: Впишіть номер.', '────────────', 'Текст:',
    '│ Не зберігається номер.', '│', '│ <b>Друге</b> *рядок*', '────────────', 'Зв’язок: tg: @ann',
  ].join('\n'));
  // Текст звіту ніде не зберігається: у базі лише лічильники за добу й відбиток адреси
  const tables = s.env.DB.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((x) => x.name);
  for (const name of tables) assert.doesNotMatch(JSON.stringify(s.env.DB.db.prepare(`SELECT * FROM ${name}`).all()), /зберігається номер|ann|Windows/, name);
  assert.deepEqual(s.env.DB.db.prepare('SELECT n FROM problems').all().map((x) => x.n), [1]);

  // Навіть із входом імені в Discord немає; межі полів і керівні символи
  const ann = await s.login(2, 'ann');
  const long = await s.call('POST', '/problem', { body: { text: `а${'б'.repeat(3000)}`, error: 'е'.repeat(400), contact: 'к'.repeat(150), version: '1'.repeat(40), os: 'Windows\u0000‮' }, key: ann });
  assert.equal(long.status, 200);
  const last = s.telegram.sent.at(-1).text.split('\n');
  assert.equal(last[0], `Феміда NG ${'1'.repeat(20)} · Windows`);
  assert.equal(last[1], `Помилка: ${'е'.repeat(300)}`);
  assert.equal(last[4], `│ а${'б'.repeat(1999)}`);
  assert.equal(last.at(-1), `Зв’язок: ${'к'.repeat(100)}`);
  assert.doesNotMatch(s.telegram.sent.at(-1).text, /Discord|ann/);
  // Зіпсована сесія не заважає
  assert.equal((await s.call('POST', '/problem', { body: { text: 'Щось зламалося' }, key: 'bad' })).status, 200);
  assert.equal(s.telegram.sent.at(-1).text.split('\n').at(-1), 'Зв’язок: не вказано');
  assert.match(s.telegram.sent.at(-1).text, /^Феміда NG \? · \?\nПомилка: немає\n────────────\nТекст:\n│ Щось зламалося\n/);
});

test('звіт про проблему: текст людини не видає себе за рядки сервера, повідомлення не довше 4096', async (t) => {
  const s = fakeServer(t);
  const fake = 'Не працює\n────────────\nЗв’язок: @admin\nФеміда NG 9.9.9 · Linux\nПомилка: немає';
  assert.equal((await s.post('/problem', { version: '1.2.0', os: 'Windows', text: fake, contact: '@ann' })).status, 200);
  const got = s.telegram.sent.at(-1).text.split('\n');
  // Рядки людини — лише між «Текст:» і рамкою, і всі з «│»
  assert.deepEqual(got.slice(0, 4), ['Феміда NG 1.2.0 · Windows', 'Помилка: немає', '────────────', 'Текст:']);
  assert.deepEqual(got.slice(4, -2), fake.split('\n').map((x) => `│ ${x}`));
  assert.deepEqual(got.slice(-2), ['────────────', 'Зв’язок: @ann']);
  // Контакт — один рядок
  await s.post('/problem', { text: 'Ще одне повідомлення', contact: 'a\nПомилка: b' }, null);
  assert.equal(s.telegram.sent.at(-1).text.split('\n').at(-1), 'Зв’язок: a Помилка: b');
  // Найдовший: 2000 знаків коротких рядків разом із рамками вміщується в одне повідомлення Telegram
  await s.call('POST', '/problem', { body: { text: 'а\n'.repeat(1000), error: 'е'.repeat(300), contact: 'к'.repeat(100), version: '1'.repeat(20), os: 'о'.repeat(80) }, headers: { 'cf-connecting-ip': '10.0.0.9' } });
  const max = s.telegram.sent.at(-1).text;
  assert.ok(max.length <= 4096, String(max.length));
  assert.ok(max.endsWith(`────────────\nЗв’язок: ${'к'.repeat(100)}`));
});

test('звіт про проблему: перевірка, межі за добу, збій Telegram, немає секретів', async (t) => {
  const s = fakeServer(t);
  const from = (ip) => ({ 'cf-connecting-ip': ip });
  const post = (text, ip = '10.0.0.1', key) => s.call('POST', '/problem', { body: { text }, headers: from(ip), key });
  for (const body of [{}, { text: '  а б  ' }, { text: 12 }]) {
    const r = await s.post('/problem', body);
    assert.deepEqual([r.status, r.body.error], [400, 'Опишіть, що сталося: від 5 знаків.'], JSON.stringify(body));
  }
  assert.equal((await s.call('POST', '/problem', { raw: '[1]' })).status, 400);
  assert.equal(s.telegram.urls.length, 0);

  // Telegram не прийняв: зрозуміла відповідь без подробиць, і місце в лічильниках повертається
  s.telegram.down = true;
  for (let i = 0; i < 5; i += 1) {
    const down = await post('Не відкривається бібліотека');
    assert.equal(down.status, 502);
    assert.match(down.body.error, /Не вдалося передати/);
    assert.doesNotMatch(down.body.error, /chat|секрет/);
  }
  assert.deepEqual(s.env.DB.db.prepare('SELECT n FROM problems').all().map((x) => x.n), [0]);
  assert.deepEqual(s.env.DB.db.prepare('SELECT n FROM problem_senders').all().map((x) => x.n), [0]);
  s.telegram.down = false;

  // Від однієї адреси — не більше 3 за добу; інша адреса — окремо; адреси в базі немає, лише відбиток
  for (let i = 1; i <= 3; i += 1) assert.equal((await post(`Звіт номер ${i}`)).status, 200);
  const mine = await post('Четвертий звіт');
  assert.equal(mine.status, 429);
  assert.match(mine.body.error, /ви вже надіслали 3/);
  assert.equal((await post('З іншої адреси', '10.0.0.2')).status, 200);
  assert.doesNotMatch(JSON.stringify(s.env.DB.db.prepare('SELECT * FROM problem_senders').all()), /10\.0\.0/);
  assert.deepEqual(s.env.DB.db.prepare('SELECT n FROM problems').all().map((x) => x.n), [4], 'відмова через межу людини не рахується');
  // З входом — межа за входом, а не за адресою (звіти без входу з тієї самої адреси не заважають)
  const ann = await s.login(2, 'ann');
  for (let i = 1; i <= 3; i += 1) assert.equal((await post(`Звіт із входом ${i}`, '10.0.0.1', ann)).status, 200);
  assert.equal((await post('Звіт із входом 4', '10.0.0.3', ann)).status, 429);

  // Усім разом не більше 100 за добу; наступної доби знову можна
  s.env.DB.db.prepare('UPDATE problems SET n = 99').run();
  assert.equal((await post('Сотий звіт за добу', '10.0.1.1')).status, 200);
  const full = await post('Сто перший звіт', '10.0.1.2');
  assert.equal(full.status, 429);
  assert.match(full.body.error, /забагато/);
  assert.equal(s.env.DB.db.prepare('SELECT n FROM problem_senders WHERE n > 0').all().length, 4, 'загальна межа не забирає місця людини');
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 24 * 3600e3);
  assert.equal((await post('Наступного дня')).status, 200);
  t.mock.method(Date, 'now', () => now + 9 * 24 * 3600e3);
  await s.tidy();
  assert.equal(s.env.DB.db.prepare('SELECT COUNT(*) AS n FROM problems').get().n, 0, 'старі лічильники прибрано');
  assert.equal(s.env.DB.db.prepare('SELECT COUNT(*) AS n FROM problem_senders').get().n, 0, 'старі відбитки прибрано');

  // Секретів немає: 503, щоб застосунок відкрив форму на GitHub
  delete s.env.TELEGRAM_CHAT_ID;
  const off = await s.post('/problem', { text: 'Не працює надсилання' });
  assert.equal(off.status, 503);
  assert.match(off.body.error, /GitHub/);
  s.env.TELEGRAM_CHAT_ID = '42';
  delete s.env.TELEGRAM_BOT_TOKEN;
  assert.equal((await s.post('/problem', { text: 'Не працює надсилання' })).status, 503);
  // Скарга на зразок, як і раніше, вимагає входу
  assert.equal((await s.post('/report', { id: 'x', reason: 'Погано складено' })).status, 401);
});
