// Бібліотека зразків. Переглядати й брати може кожен; ділитися та скаржитися — після входу через Discord.
// Ідентифікатор Discord не зберігається: лише його відбиток, потрібний для меж і блокування.
const DAY = 24 * 3600e3;
const SESSION = 60 * DAY;
// Разом із відхиленими: вистачає, щоб виправити текст і спробувати знову
const PER_PERSON = 10;
// Разом за добу: щоб перевірки не вичерпали місячних кредитів
const PER_DAY = 150;
const REPORTS = 3;
const LIST = 2000;
// Сторінка списку: типово й найбільше
const PAGE = 50;
const MAX_PAGE = 200;
// Скільки рядків переглянути заради пошуку по тексту за один запит
const SCAN = 2000;
// Видів у фільтрі: D1 приймає до 100 параметрів у запиті, решта — інші умови й курсор
const MAX_TYPES = 90;
// Зразок до 200 000 знаків; у тілі запиту текст ще й екранований
const MAX_BODY = 450000;
const MAX_TEXT = 200000;
const RETRY = 3;
// Звіти про проблеми: усім разом за добу й найбільші розміри полів
const PROBLEMS = 100;
// Від однієї людини (чи адреси) за добу
const PROBLEMS_EACH = 3;
const PROBLEM = { text: 2000, error: 300, contact: 100 };
const TELEGRAM_OFF = 'Звіти через сервер зараз не приймаються. Скористайтеся формою на GitHub.';
// Пакет правил: рядок JSON до 200 000 знаків (як приймає застосунок); у тілі запиту він ще й екранований
const MAX_RULES = 200000;
const MAX_RULES_BODY = 450000;
const KEEP_RULES = 20;

class Refusal extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const must = (ok, message, status) => { if (!ok) throw new Refusal(message, status); };
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]+/g, ' ').trim().slice(0, max).toWellFormed();
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

// ---------- хто це ----------
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const key = (env) => {
  if (!env.SESSION_KEY) throw new Error('SESSION_KEY');
  return crypto.subtle.importKey('raw', enc.encode(env.SESSION_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
};
const sign = async (env, text) => hex(await crypto.subtle.sign('HMAC', await key(env), enc.encode(text)));
const person = async (env, id) => (await sign(env, `user:${id}`)).slice(0, 32);
const unhex = (s) => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));

async function session(env, req) {
  const m = (req.headers.get('authorization') ?? '').match(/^Bearer ([0-9a-f]{32})\.(\d+)\.([\w%.!~*'()-]*)\.([0-9a-f]{64})$/);
  const ok = m && Number(m[2]) > Date.now() && await crypto.subtle.verify('HMAC', await key(env), unhex(m[4]), enc.encode(`session:${m[1]}.${m[2]}.${m[3]}`));
  must(ok, 'Увійдіть через Discord.', 401);
  return { who: m[1], author: decodeURIComponent(m[3]), owner: await isOwner(env, m[1]) };
}
const isOwner = async (env, who) => Boolean(env.OWNER_ID) && who === await person(env, env.OWNER_ID);

async function login(env, { token }) {
  must(typeof token === 'string' && /^[\w.-]{10,200}$/.test(token), 'Увійдіть через Discord ще раз.');
  let r = null;
  // Discord часом відхиляє спільні адреси Cloudflare: другої спроби зазвичай досить
  for (let i = 0; i < 3 && !r?.ok; i += 1) {
    if (i) await new Promise((ok) => { setTimeout(ok, 700 * i); });
    r = await fetch(`${env.DISCORD_API || 'https://discord.com/api/v10'}/oauth2/@me`, { headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'DiscordBot (https://github.com/XomyakDru/ng-femida, 1.0)' } }).catch(() => null);
    if (r?.status === 401) break;
  }
  must(r && (r.ok || r.status === 401), 'Discord не відповідає. Спробуйте ще раз за хвилину.', 503);
  const me = r.ok ? await r.json() : {};
  // Ключ, виданий іншому застосунку, не підходить
  must(me.application?.id === env.DISCORD_CLIENT_ID && /^\d+$/.test(me.user?.id ?? ''), 'Увійдіть через Discord ще раз.', 401);
  const who = await person(env, me.user.id);
  const author = clean(me.user.global_name || me.user.username, 40);
  const body = `${who}.${Date.now() + SESSION}.${encodeURIComponent(author)}`;
  return { session: `${body}.${await sign(env, `session:${body}`)}`, author, owner: await isOwner(env, who) };
}

// ---------- зразки ----------
// «Корисно» — з лічильника useful (u), а не підрахунком голосів для кожного рядка
const COLUMNS = "id, type, label, title, note, CASE shown WHEN 1 THEN author ELSE '' END AS author, taken, at, COALESCE(u.n, 0) AS useful";
const ITEMS = 'items LEFT JOIN useful u ON u.item = items.id';
/** Перелічити голоси зразка заново: у тому самому пакеті, що й зміна голосу; без голосів рядка немає. */
const recount = (env, id) => [
  env.DB.prepare('INSERT INTO useful (item, n) SELECT ?1, COUNT(*) FROM votes WHERE item = ?1 ON CONFLICT (item) DO UPDATE SET n = excluded.n').bind(id),
  env.DB.prepare('DELETE FROM useful WHERE item = ? AND n = 0').bind(id),
];
const all = async (q) => (await q.all()).results;
const changed = async (q) => (await q.run()).meta.changes > 0;

async function settle(env, review, item) {
  let v;
  try {
    v = await review({ ...item, author: item.shown ? item.author : '', payload: JSON.parse(item.payload) });
  } catch {
    await env.DB.prepare('UPDATE items SET tried = ? WHERE id = ?').bind(Date.now(), item.id).run();
    return null;
  }
  const status = { publish: 'published', reject: 'rejected', hold: 'hold' }[v.verdict];
  // Відхилений текст не зберігається. Поки йшла перевірка, автор міг прибрати зразок
  await env.DB.prepare("UPDATE items SET status = ?1, reason = ?2, payload = CASE ?1 WHEN 'rejected' THEN '{}' ELSE payload END WHERE id = ?3 AND status = 'queue'").bind(status, status === 'published' ? '' : v.reason, item.id).run();
  return { status, reason: status === 'rejected' ? v.reason : '' };
}

async function share(env, me, body, review) {
  const title = clean(body.title, 80);
  const note = clean(body.note, 300);
  const p = body.payload;
  must(title.length >= 5, 'Назвіть зразок: від 5 літер.');
  must(/^\w{1,40}$/.test(body.type ?? '') && isObject(p) && isObject(p.input), 'Зразок пошкоджено.');
  const payload = JSON.stringify({ input: p.input, override: isObject(p.override) ? p.override : null, layout: isObject(p.layout) ? p.layout : null });
  must(payload.length <= MAX_TEXT, 'Зразок завеликий. Скоротіть текст.');
  const hash = hex(await crypto.subtle.digest('SHA-256', enc.encode(`${body.type}:${payload}`)));
  must(!(await env.DB.prepare("SELECT 1 FROM items WHERE hash = ? AND status IN ('published', 'hold', 'queue')").bind(hash).first()), 'Такий самий зразок уже є в бібліотеці.', 409);

  const at = Date.now();
  const item = { id: crypto.randomUUID(), type: body.type, label: /^[А-ЯІЇЄҐ]{1,8}$/.test(body.label ?? '') ? body.label : '', title, note, payload, who: me.who, author: me.author, shown: body.anonymous === true ? 0 : 1 };
  const added = await changed(env.DB.prepare(`INSERT INTO items (id, type, title, note, payload, hash, who, author, shown, status, at, tried, label)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'queue', ?10, ?10, ?14 WHERE (SELECT COUNT(*) FROM items WHERE who = ?7 AND at > ?11) < ?12 AND (SELECT COUNT(*) FROM items WHERE at > ?11) < ?13`)
    .bind(item.id, item.type, title, note, payload, hash, me.who, me.author, item.shown, at, at - DAY, me.owner ? PER_DAY : PER_PERSON, PER_DAY, item.label));
  must(added, `За добу можна надіслати ${PER_PERSON} зразків, а всім разом ${PER_DAY}. Спробуйте завтра.`, 429);
  return { id: item.id, ...(await settle(env, review, item) ?? { status: 'queue', reason: '' }) };
}

const remove = (env, id, reason = '') => env.DB.batch([
  env.DB.prepare("UPDATE items SET status = ?, reason = ?, payload = '{}' WHERE id = ?").bind(reason ? 'rejected' : 'gone', reason, id),
  env.DB.prepare('DELETE FROM reports WHERE item = ?').bind(id),
  env.DB.prepare('DELETE FROM votes WHERE item = ?').bind(id),
  env.DB.prepare('DELETE FROM useful WHERE item = ?').bind(id),
]);

async function report(env, me, { id, reason }) {
  const why = clean(reason, 300);
  must(why.length >= 5, 'Напишіть, що не так зі зразком.');
  must(await env.DB.prepare("SELECT 1 FROM items WHERE id = ? AND status = 'published'").bind(String(id)).first(), 'Зразка вже немає.', 404);
  await env.DB.batch([
    env.DB.prepare('INSERT OR REPLACE INTO reports (item, who, reason) VALUES (?, ?, ?)').bind(String(id), me.who, why),
    // Кілька скарг ховають зразок, доки не вирішить власник; схвалене ним лишається видимим
    env.DB.prepare("UPDATE items SET status = 'hold', reason = 'Скарги' WHERE id = ?1 AND approved = 0 AND status = 'published' AND (SELECT COUNT(*) FROM reports WHERE item = ?1) >= ?2").bind(String(id), REPORTS),
  ]);
  return {};
}

/** «Корисно»: один голос від людини; за власний зразок голосувати не можна. Зняти свій голос можна завжди. */
async function vote(env, me, { id, on }) {
  id = String(id);
  const count = async () => (await env.DB.prepare('SELECT n FROM useful WHERE item = ?').bind(id).first())?.n ?? 0;
  if (on === false) {
    await env.DB.batch([env.DB.prepare('DELETE FROM votes WHERE item = ? AND who = ?').bind(id, me.who), ...recount(env, id)]);
    return { on: false, useful: await count() };
  }
  // Голос додається одним запитом і лише за опублікований чужий зразок
  const [added] = await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO votes (item, who) SELECT ?1, ?2 WHERE EXISTS (SELECT 1 FROM items WHERE id = ?1 AND status = 'published' AND who != ?2)").bind(id, me.who),
    ...recount(env, id),
  ]);
  if (!added.meta.changes && !(await env.DB.prepare('SELECT 1 FROM votes WHERE item = ? AND who = ?').bind(id, me.who).first())) {
    // Чому не додано: пояснення лише тут, у рідкісному випадку
    const x = await env.DB.prepare("SELECT who FROM items WHERE id = ? AND status = 'published'").bind(id).first();
    must(x, 'Зразка вже немає.', 404);
    must(x.who !== me.who, 'Свій зразок оцінити не можна.');
  }
  return { on: true, useful: await count() };
}

/** «Взяли»: один раз на добу від людини. Хто — відбиток входу, а без входу — відбиток адреси (саму адресу не зберігаємо). */
async function take(env, { id }, req) {
  id = String(id);
  const me = await session(env, req).catch(() => null);
  const who = me ? me.who : (await sign(env, `ip:${req.headers.get('cf-connecting-ip') ?? ''}`)).slice(0, 32);
  const fresh = await changed(env.DB.prepare("INSERT OR IGNORE INTO takes (item, who, day) SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM items WHERE id = ?1 AND status = 'published')").bind(id, who, today()));
  if (fresh) await env.DB.prepare("UPDATE items SET taken = taken + 1 WHERE id = ? AND status = 'published'").bind(id).run();
  return {};
}

// ---------- звіт про проблему ----------
// Текст із рядками: кожен рядок очищено, порожніх підряд не більше одного
const lines = (v, max) => String(v ?? '').replace(/\r\n?/g, '\n').split('\n').map((x) => clean(x, max)).join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max).toWellFormed();
const today = () => new Date(Date.now()).toISOString().slice(0, 10);

// Рамка між рядками, які склав сервер, і текстом людини
const RULE = '────────────';
// Найбільша довжина повідомлення в Telegram
const TELEGRAM_MAX = 4096;
// Хто надсилає: відбиток входу, а без входу — відбиток адреси (самої адреси не зберігаємо), як у «Взяли»
const sender = async (env, req) => {
  const me = await session(env, req).catch(() => null);
  return me ? me.who : (await sign(env, `ip:${req.headers.get('cf-connecting-ip') ?? ''}`)).slice(0, 32);
};
// Місце в лічильнику за добу: true — зайнято; повернути — коли Telegram не прийняв
const takeSlot = async (env, sql, args) => changed(env.DB.prepare(sql).bind(...args));
const giveBack = (env, sql, args) => env.DB.prepare(sql).bind(...args).run().catch(() => {});

/**
 * Звіт іде розробникові в Telegram і ніде не зберігається. Вхід не потрібен, імен не додаємо: зв’язок — лише те, що людина вписала сама.
 * Спершу рядки, які склав сервер (версія, система, помилка — кожен в один рядок), далі рамка, «Текст:» і текст людини, у якому кожен рядок
 * позначено «│», тож видати себе за рядок сервера він не може; останній — контакт.
 */
async function problem(env, body, req) {
  must(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID, TELEGRAM_OFF, 503);
  const text = lines(body.text, PROBLEM.text);
  must(text.replace(/\s/g, '').length >= 5, 'Опишіть, що сталося: від 5 знаків.');
  const version = clean(body.version, 20);
  const os = clean(body.os, 80);
  const error = clean(body.error, PROBLEM.error);
  const contact = clean(body.contact, PROBLEM.contact);
  const who = await sender(env, req);
  const day = today();
  // Лічильники за добу: лише кількість, без тексту й адрес. Місце займається до надсилання й повертається, якщо Telegram не прийняв
  const mine = [day, who, PROBLEMS_EACH];
  must(await takeSlot(env, 'INSERT INTO problem_senders (day, who, n) VALUES (?1, ?2, 1) ON CONFLICT (day, who) DO UPDATE SET n = n + 1 WHERE n < ?3', mine),
    `Сьогодні ви вже надіслали ${PROBLEMS_EACH} повідомлення. Спробуйте завтра або скористайтеся формою на GitHub.`, 429);
  const release = () => Promise.all([
    giveBack(env, 'UPDATE problem_senders SET n = n - 1 WHERE day = ? AND who = ? AND n > 0', [day, who]),
    giveBack(env, 'UPDATE problems SET n = n - 1 WHERE day = ? AND n > 0', [day]),
  ]);
  if (!(await takeSlot(env, 'INSERT INTO problems (day, n) VALUES (?1, 1) ON CONFLICT (day) DO UPDATE SET n = n + 1 WHERE n < ?2', [day, PROBLEMS]))) {
    await giveBack(env, 'UPDATE problem_senders SET n = n - 1 WHERE day = ? AND who = ? AND n > 0', [day, who]);
    must(false, 'Сьогодні звітів уже забагато. Спробуйте завтра або скористайтеся формою на GitHub.', 429);
  }
  // Звичайний текст без parse_mode: розмітка з тексту людини не спрацює
  const head = [`Феміда NG ${version || '?'} · ${os || '?'}`, `Помилка: ${error || 'немає'}`, RULE, 'Текст:'];
  const tail = [RULE, `Зв’язок: ${contact || 'не вказано'}`];
  const room = TELEGRAM_MAX - [...head, ...tail].join('\n').length - 2;
  const quoted = text.split('\n').map((x) => (x ? `│ ${x}` : '│')).join('\n').slice(0, room).toWellFormed();
  const message = [...head, quoted, ...tail].join('\n');
  const r = await fetch(`${env.TELEGRAM_API || 'https://api.telegram.org'}/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: message, link_preview_options: { is_disabled: true } }),
  }).catch(() => null);
  if (!r?.ok) {
    await release();
    must(false, 'Не вдалося передати повідомлення розробникові. Спробуйте ще раз за кілька хвилин.', 502);
  }
  return {};
}

// ---------- список ----------
// Порядок і ключ курсора: після якого рядка продовжувати. EXPR — як порахувати ключ у WHERE (там назв стовпців вибірки немає)
const ORDER = { new: ['at', 'id'], popular: ['taken', 'at', 'id'], useful: ['useful', 'at', 'id'] };
const EXPR = { at: 'items.at', id: 'items.id', taken: 'items.taken', useful: 'COALESCE(u.n, 0)' };
const fold = (v) => String(v ?? '').toLowerCase();

/** Сторінка списку: ?after=курсор&type=a,b&label=&since=&q=&sort=new|popular|useful&limit= */
async function page(env, p) {
  const sort = Object.hasOwn(ORDER, p.sort) ? p.sort : 'new';
  const keys = ORDER[sort];
  const limit = Math.min(MAX_PAGE, Math.max(1, Math.trunc(Number(p.limit)) || PAGE));
  const types = [...new Set(String(p.type ?? '').split(',').filter((t) => /^\w{1,40}$/.test(t)))];
  must(types.length <= MAX_TYPES, `Забагато видів у фільтрі: до ${MAX_TYPES}.`);
  const where = ["items.status = 'published'"];
  const args = [];
  if (types.length) { where.push(`type IN (${types.map(() => '?').join(', ')})`); args.push(...types); }
  if (/^[А-ЯІЇЄҐ]{1,8}$/.test(p.label ?? '')) { where.push('label = ?'); args.push(p.label); }
  if (/^\d{1,15}$/.test(p.since ?? '')) { where.push('at > ?'); args.push(Number(p.since)); }
  // Курсор — значення ключів останнього рядка: числа, а наприкінці id
  let after = String(p.after ?? '').split('.');
  must(after.length === 1 && !after[0] || (after.length === keys.length && after.slice(0, -1).every((x) => /^\d{1,15}$/.test(x)) && /^[0-9a-f-]{36}$/.test(after.at(-1))), 'Невірний запит.');
  after = after[0] ? [...after.slice(0, -1).map(Number), after.at(-1)] : null;
  // SQLite не зводить кирилицю до малих літер, тож текст шукаємо тут, переглядаючи рядки частинами
  const q = fold(clean(p.q, 100));
  const fits = (x) => !q || fold(`${x.title} ${x.note} ${x.author}`).includes(q);
  const chunk = q ? 400 : limit + 1;
  const items = [];
  let scanned = 0;
  let more = true;
  while (items.length <= limit && more && scanned < SCAN) {
    const sql = `SELECT ${COLUMNS} FROM ${ITEMS} WHERE ${where.join(' AND ')}${after ? ` AND (${keys.map((k) => EXPR[k]).join(', ')}) < (${keys.map(() => '?').join(', ')})` : ''} ORDER BY ${keys.map((k) => `${EXPR[k]} DESC`).join(', ')} LIMIT ?`;
    const rows = await all(env.DB.prepare(sql).bind(...args, ...(after ?? []), chunk));
    scanned += rows.length;
    more = rows.length === chunk;
    for (const x of rows) {
      after = keys.map((k) => x[k]);
      if (fits(x) && items.push(x) > limit) break;
    }
  }
  // Зайвий рядок лише показує, що далі ще щось є; курсор — останній показаний або останній переглянутий
  const full = items.length > limit;
  if (full) items.length = limit;
  const last = full ? keys.map((k) => items.at(-1)[k]) : after;
  return { items, next: (full || (more && scanned >= SCAN)) && last ? last.join('.') : '' };
}

const LIST_PARAMS = ['after', 'type', 'label', 'since', 'q', 'sort', 'limit'];

// ---------- власник ----------
async function desk(env) {
  const [items, reports, blocked] = await Promise.all([
    all(env.DB.prepare("SELECT id, type, title, note, author, status, reason, at FROM items WHERE status = 'hold' OR (status = 'published' AND id IN (SELECT item FROM reports)) ORDER BY at LIMIT 100")),
    all(env.DB.prepare('SELECT item, reason FROM reports LIMIT 500')),
    all(env.DB.prepare('SELECT who, author FROM blocked ORDER BY at DESC LIMIT 200')),
  ]);
  return { items: items.map((x) => ({ ...x, reports: reports.filter((r) => r.item === x.id).map((r) => r.reason) })), blocked };
}

async function decide(env, { id, action, who }) {
  if (action === 'unblock') { await env.DB.prepare('DELETE FROM blocked WHERE who = ?').bind(String(who)).run(); return {}; }
  const item = await env.DB.prepare("SELECT id, who, author FROM items WHERE id = ? AND status IN ('published', 'hold', 'queue')").bind(String(id)).first();
  must(item, 'Зразка вже немає.', 404);
  if (action === 'keep') {
    await env.DB.batch([
      env.DB.prepare("UPDATE items SET status = 'published', approved = 1, reason = '' WHERE id = ?").bind(item.id),
      env.DB.prepare('DELETE FROM reports WHERE item = ?').bind(item.id),
    ]);
  } else if (action === 'remove') {
    await remove(env, item.id, 'Прибрав власник бібліотеки.');
  } else {
    must(action === 'block', 'Невідома дія.');
    must(!(await isOwner(env, item.who)), 'Це ваш власний зразок.');
    await env.DB.batch([
      env.DB.prepare('INSERT OR REPLACE INTO blocked (who, author, at) VALUES (?, ?, ?)').bind(item.who, item.author, Date.now()),
      env.DB.prepare('DELETE FROM reports WHERE item IN (SELECT id FROM items WHERE who = ?)').bind(item.who),
      env.DB.prepare('DELETE FROM votes WHERE item IN (SELECT id FROM items WHERE who = ?1) OR who = ?1').bind(item.who),
      env.DB.prepare("UPDATE items SET status = 'gone', payload = '{}' WHERE who = ?").bind(item.who),
      // Голоси заблокованого зникли й з чужих зразків: лічильники перераховуються (рідкісна дія власника)
      env.DB.prepare('UPDATE useful SET n = (SELECT COUNT(*) FROM votes WHERE votes.item = useful.item)'),
      env.DB.prepare('DELETE FROM useful WHERE n = 0'),
    ]);
  }
  return {};
}

/** Раз на 20 хвилин: те, що чекало на перевірку, і прибирання старих рядків. */
export async function tidy(env, review) {
  const t = Date.now();
  await env.DB.prepare("DELETE FROM items WHERE at < ? AND status IN ('gone', 'rejected')").bind(t - 7 * DAY).run();
  await env.DB.prepare('DELETE FROM problems WHERE day < ?').bind(new Date(t - 7 * DAY).toISOString().slice(0, 10)).run();
  await env.DB.prepare('DELETE FROM problem_senders WHERE day < ?').bind(new Date(t - 2 * DAY).toISOString().slice(0, 10)).run();
  await env.DB.prepare('DELETE FROM takes WHERE day < ?').bind(new Date(t - 2 * DAY).toISOString().slice(0, 10)).run();
  // Голоси й лічильники зразків, яких у базі вже немає
  await env.DB.batch([
    env.DB.prepare('DELETE FROM votes WHERE item NOT IN (SELECT id FROM items)'),
    env.DB.prepare('DELETE FROM useful WHERE item NOT IN (SELECT id FROM items)'),
  ]);
  const rows = await all(env.DB.prepare("SELECT * FROM items WHERE status = 'queue' AND tried < ? ORDER BY tried LIMIT ?").bind(t - 120000, RETRY));
  for (const item of rows) if (!(await settle(env, review, item))) break;
}

// ---------- пакет правил ----------
// Сервер підпис не ставить (закритого ключа в нього немає) і лише зберігає підписаний власником пакет.
// Справжність перевіряє застосунок своїм вбудованим ключем; RULES_PUBLIC_KEY — той самий ключ на сервері, щоб не прийняти помилковий файл.
// Прибраний пакет лишається рядком без тексту: його id зайнятий, і новий пакет має бути новішим (застосунки, що вже взяли прибраний, інакше не оновляться)
const RULES_ID = /^(\d{4})-(\d{2})-(\d{2})(?:\.(\d{1,3}))?$/;
const rulesOrder = (id) => { const m = id.match(RULES_ID); return [`${m[1]}${m[2]}${m[3]}`, Number(m[4] ?? 0)]; };
const newer = (a, b) => { const [x, y] = [rulesOrder(a), rulesOrder(b)]; return x[0] === y[0] ? x[1] > y[1] : x[0] > y[0]; };
/** Дата з id пакета (мс, UTC) або NaN, якщо такого дня немає (2026-02-30). */
const rulesDate = (id) => {
  const [, y, mo, d] = id.match(RULES_ID).map(Number);
  const t = Date.UTC(y, mo - 1, d);
  const x = new Date(t);
  return x.getUTCFullYear() === y && x.getUTCMonth() === mo - 1 && x.getUTCDate() === d ? t : NaN;
};
const NO_CONTENT = Symbol('204');
const RULES_KEY_FORMAT = /^[A-Za-z0-9+/]{43}=$/;
const NO_RULES_KEY = 'Пакети правил не приймаються: на сервері не задано секрет RULES_PUBLIC_KEY (відкритий ключ, який надрукував sign-rules.mjs --init).';
const BAD_RULES_KEY = 'Секрет RULES_PUBLIC_KEY має бути відкритим ключем Ed25519: 44 знаки base64, як його надрукував sign-rules.mjs --init.';
// Розібраний ключ: перевіряється й імпортується один раз на рядок ключа
const rulesKeys = new Map();

function rulesKey(env) {
  const raw = env.RULES_PUBLIC_KEY;
  must(raw, NO_RULES_KEY, 503);
  if (!rulesKeys.has(raw)) {
    const bytes = RULES_KEY_FORMAT.test(raw) ? Uint8Array.from(atob(raw), (c) => c.charCodeAt(0)) : null;
    rulesKeys.set(raw, bytes?.length === 32 ? crypto.subtle.importKey('raw', bytes, { name: 'Ed25519' }, false, ['verify']).catch(() => null) : Promise.resolve(null));
  }
  return rulesKeys.get(raw);
}

async function rulesNow(env) {
  const x = await env.DB.prepare("SELECT body, sig, id, at FROM rules WHERE body != '' ORDER BY at DESC LIMIT 1").first();
  return x ? { pack: x.body, sig: x.sig, id: x.id, at: x.at } : NO_CONTENT;
}

async function signedBy(pub, text, sig) {
  try {
    return await crypto.subtle.verify('Ed25519', pub, Uint8Array.from(atob(sig), (c) => c.charCodeAt(0)), enc.encode(text));
  } catch {
    return false;
  }
}

/** Прибрати пакет: GET /rules знову віддає попередній (застосунки, що вже взяли прибраний, тримають його до новішого). */
async function rulesRemove(env, id) {
  must(typeof id === 'string' && RULES_ID.test(id), 'Вкажіть id пакета, який прибрати: на кшталт 2026-12-09.');
  must(await changed(env.DB.prepare("UPDATE rules SET body = '', sig = '' WHERE id = ? AND body != ''").bind(id)), `Пакета ${id} на сервері немає.`, 404);
  const now = await rulesNow(env);
  return { removed: id, id: now === NO_CONTENT ? '' : now.id };
}

async function rulesPut(env, body) {
  if (body.remove !== undefined) return rulesRemove(env, body.remove);
  const { pack, sig } = body;
  const pub = await rulesKey(env);
  must(pub, BAD_RULES_KEY, 503);
  must(typeof pack === 'string' && pack.length <= MAX_RULES, 'Пакет правил порожній або завеликий.');
  must(typeof sig === 'string' && /^[A-Za-z0-9+/]{86}==$/.test(sig), 'Немає підпису пакета.');
  let p = null;
  try { p = JSON.parse(pack); } catch { /* пояснення нижче */ }
  must(isObject(p) && p.v === 1 && typeof p.id === 'string' && RULES_ID.test(p.id) && !Number.isNaN(rulesDate(p.id)), 'Це не пакет правил версії 1 з id на кшталт 2026-12-09.');
  // id — дата випуску: з майбутнього (більше ніж на добу, з огляду на часові пояси) його не зможе перевершити жоден наступний пакет
  must(rulesDate(p.id) <= Date.now() + DAY, `id ${p.id} — дата з майбутнього. Поставте сьогоднішню дату.`);
  must(await signedBy(pub, pack, sig), 'Підпис не підходить до ключа RULES_PUBLIC_KEY.');
  const last = await env.DB.prepare('SELECT id FROM rules ORDER BY at DESC LIMIT 1').first();
  // Застосунок старіший пакет не бере, тож і тут: повернути зміни — новим пакетом із новим id
  must(!last || newer(p.id, last.id), `Потрібен id, новіший за ${last?.id}.`, 409);
  const at = Math.max(Date.now(), (await env.DB.prepare('SELECT MAX(at) AS at FROM rules').first())?.at + 1 || 0);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO rules (id, body, sig, at) VALUES (?, ?, ?, ?)').bind(p.id, pack, sig, at),
    env.DB.prepare('DELETE FROM rules WHERE id NOT IN (SELECT id FROM rules ORDER BY at DESC LIMIT ?)').bind(KEEP_RULES),
  ]);
  return { id: p.id, at };
}

/** Власник: вхід через Discord або секрет RULES_TOKEN (для інструмента sign-rules.mjs). */
async function rulesOwner(env, req) {
  const m = (req.headers.get('authorization') ?? '').match(/^Bearer (\S{32,200})$/);
  if (env.RULES_TOKEN && env.RULES_TOKEN.length >= 32 && m && !m[1].includes('.')) {
    const [a, b] = await Promise.all([sign(env, `rules:${m[1]}`), sign(env, `rules:${env.RULES_TOKEN}`)]);
    must(a === b, 'Невірний RULES_TOKEN.', 401);
    return;
  }
  must((await session(env, req)).owner, 'Це може лише власник бібліотеки.', 403);
}

// ---------- запити ----------
const open = {
  // Без параметрів — як для 1.1.0: усе одразу
  'GET /list': async (env, p) => (LIST_PARAMS.some((k) => Object.hasOwn(p, k)) ? page(env, p) : { items: await all(env.DB.prepare(`SELECT ${COLUMNS} FROM ${ITEMS} WHERE items.status = 'published' ORDER BY items.at DESC LIMIT ${LIST}`)) }),
  'POST /take': take,
  'POST /login': login,
  // «/report» — скарга на зразок, тож звіт про проблему має власну адресу
  'POST /problem': problem,
  'GET /rules': rulesNow,
};
const member = {
  'GET /mine': async (env, me) => ({ author: me.author, owner: me.owner, items: await all(env.DB.prepare(`SELECT id, type, title, note, taken, COALESCE(u.n, 0) AS useful, at, status, CASE status WHEN 'rejected' THEN reason ELSE '' END AS reason FROM ${ITEMS} WHERE who = ? AND status != 'gone' ORDER BY at DESC LIMIT 200`).bind(me.who)) }),
  'POST /share': share,
  'POST /report': report,
  'POST /vote': vote,
  'POST /remove': async (env, me, { id }) => {
    must(await env.DB.prepare('SELECT 1 FROM items WHERE id = ? AND who = ?').bind(String(id), me.who).first(), 'Це не ваш зразок.', 403);
    await remove(env, String(id));
    return {};
  },
};
const owner = { 'GET /desk': desk, 'POST /decide': (env, _me, body) => decide(env, body) };

async function item(env, req, id) {
  const x = await env.DB.prepare(`SELECT ${COLUMNS}, payload, status, who FROM ${ITEMS} WHERE id = ? AND status IN ('published', 'hold', 'queue')`).bind(id).first();
  must(x, 'Зразка вже немає.', 404);
  // Опублікований можна взяти й без входу; з входом — ще й чи позначено «Корисно»
  const me = x.status === 'published' ? await session(env, req).catch(() => null) : await session(env, req);
  if (x.status !== 'published') must(me.owner || me.who === x.who, 'Зразка вже немає.', 404);
  const voted = Boolean(me && await env.DB.prepare('SELECT 1 FROM votes WHERE item = ? AND who = ?').bind(id, me.who).first());
  const { who, status, payload, ...row } = x;
  return { ...row, voted, payload: JSON.parse(payload) };
}

async function read(req, max = MAX_BODY) {
  if (req.method !== 'POST') return Object.fromEntries(new URL(req.url).searchParams);
  must(Number(req.headers.get('content-length') ?? 0) <= max, 'Зразок завеликий. Скоротіть текст.', 413);
  const text = await req.text();
  must(text.length <= max, 'Зразок завеликий. Скоротіть текст.', 413);
  let body = null;
  try { body = JSON.parse(text); } catch { /* пояснення нижче */ }
  must(isObject(body), 'Невірний запит.');
  return body;
}

async function route(req, env, review) {
  const { pathname } = new URL(req.url);
  const name = `${req.method} ${pathname}`;
  if (env.LIMIT) must((await env.LIMIT.limit({ key: req.headers.get('cf-connecting-ip') ?? '' })).success, 'Забагато запитів. Зачекайте хвилину.', 429);
  const body = await read(req, name === 'POST /rules' ? MAX_RULES_BODY : MAX_BODY);
  if (name === 'POST /rules') { await rulesOwner(env, req); return rulesPut(env, body); }
  const id = req.method === 'GET' && pathname.match(/^\/item\/([0-9a-f-]{36})$/)?.[1];
  if (id) return item(env, req, id);
  if (Object.hasOwn(open, name)) return open[name](env, body, req);
  must(Object.hasOwn(member, name) || Object.hasOwn(owner, name), 'Немає такої сторінки.', 404);
  const me = await session(env, req);
  if (Object.hasOwn(owner, name)) { must(me.owner, 'Це може лише власник бібліотеки.', 403); return owner[name](env, me, body); }
  if (['POST /share', 'POST /report', 'POST /vote'].includes(name)) must(!(await env.DB.prepare('SELECT 1 FROM blocked WHERE who = ?').bind(me.who).first()), 'Власник бібліотеки закрив вам цю можливість.', 403);
  return member[name](env, me, body, review);
}

export async function handle(req, env, review) {
  const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  try {
    const out = await route(req, env, review);
    return out === NO_CONTENT ? new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } }) : reply(out);
  } catch (e) {
    return e instanceof Refusal ? reply({ error: e.message }, e.status) : reply({ error: 'Бібліотека тимчасово не працює. Спробуйте пізніше.' }, 500);
  }
}
