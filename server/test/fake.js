// Обставини для перевірок сервера без wrangler: D1 у пам’яті (node:sqlite), вигадані Discord, Telegram, Claude й обмеження запитів.
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handle, tidy } from '../src/library.js';

const SCHEMA = fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');

/** Те з D1, чим користується сервер: prepare/bind/first/all/run, batch і meta.changes. */
export function d1() {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  const query = (sql, args = []) => {
    // Як у D1: ?1 можна повторювати, «?» іде по порядку
    const q = db.prepare(sql);
    const named = /\?\d/.test(sql) ? [Object.fromEntries(args.map((v, i) => [`?${i + 1}`, v]))] : args;
    return {
      // Як у D1: не більше 100 параметрів у запиті
      bind: (...xs) => { if (xs.length > 100) throw new Error('D1: too many SQL variables'); return query(sql, xs); },
      all: async () => ({ results: q.all(...named).map((x) => ({ ...x })) }),
      first: async () => { const x = q.get(...named); return x ? { ...x } : null; },
      run: async () => ({ meta: { changes: Number(q.run(...named).changes) } }),
    };
  };
  // D1 виконує пакет однією транзакцією
  const batch = async (list) => {
    db.exec('BEGIN');
    try { const out = []; for (const q of list) out.push(await q.run()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
  };
  return { prepare: (sql) => query(sql), batch, exec: (sql) => db.exec(sql), db };
}

/** Обмеження запитів Cloudflare: n запитів на ключ, доки не скинути. */
export function fakeLimit(n) {
  const seen = new Map();
  return { limit: async ({ key }) => { seen.set(key, (seen.get(key) ?? 0) + 1); return { success: seen.get(key) <= n }; }, reset: () => seen.clear() };
}

/** Вигаданий Telegram: повідомлення збираються в sent; down — відповідає помилкою. */
export function fakeTelegram() {
  const tg = { api: 'http://telegram.test', sent: [], urls: [], down: false };
  tg.answer = async (url, init) => {
    tg.urls.push(String(url));
    if (tg.down) return Response.json({ ok: false, description: 'Bad Request: chat not found' }, { status: 400 });
    tg.sent.push(JSON.parse(init.body));
    return Response.json({ ok: true, result: { message_id: tg.sent.length } });
  };
  return tg;
}

/**
 * Сервер у пам’яті. review(зразок) → { verdict, reason } або виняток (кредити скінчилися).
 * Ключ доступу Discord «token-<id>-<ім’я>» означає людину з цим id; id 666 — ключ іншого застосунку; «token-down» — Discord не відповідає.
 */
export function fakeServer(t, { review = async () => ({ verdict: 'publish', reason: '' }), env: extra = {} } = {}) {
  const telegram = fakeTelegram();
  const env = { DB: d1(), SESSION_KEY: 'test', OWNER_ID: '1', DISCORD_CLIENT_ID: '9', DISCORD_API: 'http://discord.test', TELEGRAM_API: telegram.api, TELEGRAM_BOT_TOKEN: '123:секрет', TELEGRAM_CHAT_ID: '42', ...extra };
  const real = globalThis.fetch;
  const discord = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith(telegram.api)) return telegram.answer(url, init);
    if (!String(url).startsWith(env.DISCORD_API)) return real(url, init);
    discord.push(String(url));
    const auth = init.headers.Authorization;
    if (auth === 'Bearer token-down') return new Response('', { status: 502 });
    const m = auth.match(/^Bearer token-(\d+)-(\w+)$/);
    return m ? Response.json({ application: { id: m[1] === '666' ? 'чужий' : '9' }, user: { id: m[1], username: m[2] } }) : new Response('{}', { status: 401 });
  };
  t.after(() => { globalThis.fetch = real; });
  const server = { env, discord, telegram, review: (x) => server.reviewer(x), reviewer: review };

  /** Запит: { status, body }. key — сесія, як її видав /login. */
  server.call = async (method, path, { body, key, headers = {}, raw } = {}) => {
    const req = new Request(`http://library.test${path}`, {
      method, headers: { ...(body !== undefined || raw !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(key ? { Authorization: `Bearer ${key}` } : {}), ...headers },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
    const r = await handle(req, env, server.review);
    return { status: r.status, body: await r.json(), headers: r.headers };
  };
  server.get = (path, key) => server.call('GET', path, { key });
  server.post = (path, body, key) => server.call('POST', path, { body, key });
  server.login = async (id, name = 'user') => {
    const r = await server.post('/login', { token: `token-${id}-${name}` });
    if (r.status !== 200) throw new Error(r.body.error);
    return r.body.session;
  };
  server.tidy = () => tidy(env, server.review);
  /** Рядок напряму в базу: для меж і сторінок. */
  server.seed = (row) => {
    const x = { id: crypto.randomUUID(), type: 'free', label: 'НАК', title: 'Зразок', note: '', payload: '{"input":{}}', hash: crypto.randomUUID(), who: 'x', author: 'Олег', shown: 1, status: 'published', at: Date.now(), taken: 0, ...row };
    env.DB.db.prepare('INSERT INTO items (id, type, label, title, note, payload, hash, who, author, shown, status, at, taken) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(x.id, x.type, x.label, x.title, x.note, x.payload, x.hash, x.who, x.author, x.shown, x.status, x.at, x.taken);
    return x;
  };
  server.row = (id) => env.DB.db.prepare('SELECT * FROM items WHERE id = ?').get(id);
  return server;
}

/** Зразок для /share: n робить текст і назву різними. */
export const doc = (n, extra = {}) => ({ type: 'free', label: 'НАК', title: `Зразок ${n}`, note: '', payload: { input: { text: `Текст ${n}` }, override: null, layout: null }, ...extra });
