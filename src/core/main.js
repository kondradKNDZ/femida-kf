// Ядро застосунку в прихованому вікні «core»: та сама логіка документів, журналу й розкладу, що й у версіях 1.x.
// Файли, мережа й система — через Rust (src-tauri). Інтерфейс бачить лише відповіді на свої дії.
import { Buffer } from 'buffer';
import { gcm } from '@noble/ciphers/aes.js';
import vfs from './shims/fs.js';
import pathShim from './shims/path.js';

const { Store } = require('../engine/store');
const { createApi } = require('../api');
const { LawError } = require('../engine/docs');
const { UserError } = require('../engine/util');

const { invoke } = window.__TAURI__.core;
// Лише події, адресовані ядру
const me = window.__TAURI__.webviewWindow.getCurrentWebviewWindow();
const listen = (name, fn) => me.listen(name, fn);

/** Помилка від Rust: «КОД: текст» → Error з code, як у Node. */
const call = (cmd, args) => invoke(cmd, args).catch((e) => {
  const text = String(e?.message ?? e);
  const code = text.match(/^([A-Z_]+|TimeoutError)(:|$)/)?.[1];
  const err = new Error(text);
  if (code === 'TimeoutError') err.name = 'TimeoutError';
  else if (code) err.code = code;
  throw err;
});

const b64 = (data) => Buffer.from(typeof data === 'string' ? Buffer.from(data, 'utf8') : data).toString('base64');

const host = {
  write: (path, data, atomic = false) => call('fs_write', { args: { path, data: b64(data), base64: true, atomic } }),
  read: (path) => call('fs_read', { path, base64: false }),
  readBytes: async (path) => Buffer.from(await call('fs_read', { path, base64: true }), 'base64'),
  exists: (path) => call('fs_exists', { path }),
  mkdir: (path) => call('fs_mkdir', { path }),
  rename: (from, to) => call('fs_rename', { from, to }),
  copy: (from, to) => call('fs_copy', { from, to }),
  remove: (path) => call('fs_remove', { path }),
  folder: (title, dir) => call('dialog_folder', { title, dir }),
  save: (title, path, filter, ext) => call('dialog_save', { title, path, filter, ext }),
  open: (title, filter, ext) => call('dialog_open', { title, filter, ext }),
  openUrl: (url) => call('open_url', { url }),
  openPath: (path) => call('open_path', { path }),
  reveal: (path) => call('reveal', { path }),
  hasProtocol: (name) => call('has_protocol', { name }),
  clipText: (text) => call('clip_text', { text: String(text) }),
  clipPng: (png) => call('clip_png', { png }),
  clipFiles: (files) => call('clip_files', { files }),
  prepareDrag: (id, files, icon) => call('prepare_drag', { id, files, icon }),
  render: (kind, doc) => call('render', { kind, doc }),
  oauthListen: (stateToken) => call('oauth_listen', { stateToken }),
  oauthCode: (port) => call('oauth_code', { port }),
  oauthStop: (port) => call('oauth_stop', { port }),
};

/** fetch для ядра: запит робить Rust (лише Discord і сервер бібліотеки). */
async function request(url, init = {}) {
  const headers = Object.fromEntries(new Headers(init.headers ?? {}).entries());
  const req = { url: String(url), method: init.method ?? 'GET', headers, timeout: 120000 };
  if (init.body instanceof FormData) {
    req.form = [];
    for (const [name, v] of init.body.entries()) {
      if (typeof v === 'string') req.form.push({ name, value: v });
      else req.form.push({ name, data: Buffer.from(await v.arrayBuffer()).toString('base64'), filename: v.name ?? 'file', mime: v.type || 'application/octet-stream' });
    }
  } else if (init.body != null) req.body = typeof init.body === 'string' ? init.body : String(init.body);
  const sent = call('net', { req });
  const signal = init.signal;
  const r = await (signal ? Promise.race([sent, new Promise((_, no) => {
    if (signal.aborted) no(signal.reason);
    signal.addEventListener('abort', () => no(signal.reason), { once: true });
  })]) : sent);
  return { status: r.status, ok: r.status >= 200 && r.status < 300, text: async () => r.body, json: async () => JSON.parse(r.body) };
}

/** Шифрування адрес вебхуків і входу: AES-256-GCM ключем, який зберігає Windows (DPAPI). Читає й збережене версіями 1.x. */
function makeBox({ key, legacy }) {
  const k = Buffer.from(key, 'base64');
  const old = legacy ? Buffer.from(legacy, 'base64') : null;
  const tag = (s) => Buffer.from(s, 'latin1');
  return {
    lock(text) {
      const nonce = new Uint8Array(12);
      crypto.getRandomValues(nonce);
      const ct = gcm(k, nonce).encrypt(new TextEncoder().encode(String(text)));
      return Buffer.concat([tag('v20'), Buffer.from(nonce), Buffer.from(ct)]).toString('base64');
    },
    open(text) {
      try {
        const raw = Buffer.from(String(text), 'base64');
        const ver = raw.subarray(0, 3).toString('latin1');
        const use = ver === 'v20' ? k : ver === 'v10' ? old : null;
        if (!use || raw.length < 3 + 12 + 16) return '';
        return new TextDecoder().decode(gcm(use, raw.subarray(3, 15)).decrypt(raw.subarray(15)));
      } catch {
        return '';
      }
    },
  };
}

// Дії, помилок яких людина не бачить (фонові або тихі), і сам звіт: їхня помилка не стає «останньою»
const QUIET = new Set(['reportProblem', 'problemInfo', 'saveDraft', 'sampleTaken', 'searchDocs', 'mySamples', 'library', 'restoreUnlock', 'snapshots', 'trash', 'saveKf', 'kf']);
// restoreUnlock: неправильний пароль — не збій застосунку, у звіт про проблему не йде

async function start() {
  const [info, preload, secrets] = await Promise.all([call('paths'), call('fs_preload'), call('secrets')]);
  // macOS: шляхи з «/»
  pathShim.setPosix(/^(macos|linux)\b/i.test(String(info.os)));
  const push = (name, arg = null) => call('push', { name, arg }).catch(() => {});
  vfs.init(host, preload, (e) => push('toast', `Не вдалося зберегти дані: ${e.message}`));
  const store = new Store(pathShim.join(preload.dir, 'femida.json'));
  let update = '';
  let lastError = '';
  let active = 0;

  const notify = (title, body, doc = '') => call('notify', { title, body, doc: doc || null }).catch(() => {});
  let api;
  let scheduler;
  let rules;
  let snapshots;
  // Стан для системи: трей, автозапуск, вихід без вікна, коли нічого не лишилося
  const life = () => {
    if (!scheduler) return;
    call('lifecycle', { pending: scheduler.pending().length, busy: active > 0 || scheduler.running, autostart: store.data.settings.autostart === true }).catch(() => {});
  };
  // Заплановане змінилося: перевірка часу, стан для системи, список на сторінці «Публікація»
  const changed = () => {
    if (!scheduler) return;
    if (scheduler.pending().length) scheduler.start(); else scheduler.stop();
    life();
    push('jobs');
  };
  ({ actions: api, scheduler, rules, snapshots } = createApi({
    store, host, info, box: makeBox(secrets), notify, changed, request, update: () => update, lastError: () => lastError,
  }));
  api.installUpdate = async () => {
    if (!update) throw new UserError('Нової версії ще немає.');
    // Одна дія — це саме натискання
    if (active > 1 || scheduler.running) throw new UserError('Зачекайте: застосунок ще надсилає документ.');
    await vfs.idle();
    await call('install_update');
  };

  // Відповідь інтерфейсу — завжди об’єкт: зрозуміле повідомлення замість технічної помилки
  async function answer(run, remember) {
    try {
      return { ok: true, value: (await run()) ?? null };
    } catch (e) {
      const known = e instanceof UserError;
      const text = known ? e.message : ['EACCES', 'EPERM', 'EBUSY', 'EROFS'].includes(e?.code) ? 'Немає доступу до файлу. Закрийте його в інших програмах або оберіть іншу папку.'
        : e?.code === 'ENOSPC' ? 'На диску немає місця.' : `Не вдалося виконати дію: ${e?.message ?? e}`;
      if (remember) lastError = text;
      return { ok: false, law: e instanceof LawError, error: text };
    }
  }

  await listen('call', async ({ payload: { id, name, arg } }) => {
    // Вхід через Discord чекати не треба, щоб закрити застосунок
    const counts = ['discordLogin', 'libraryLogin'].includes(name) ? 0 : 1;
    active += counts;
    let value;
    try {
      value = await answer(() => {
        if (!Object.hasOwn(api, name)) throw new UserError('Невідома дія.');
        return api[name](arg ?? {});
      }, !QUIET.has(name));
    } finally {
      active -= counts;
    }
    // Відповідь могла вже бути непотрібною (вікно закрили) — це не помилка
    await call('reply', { id, value: JSON.parse(JSON.stringify(value)) }).catch(() => {});
    // Після кожної дії — лише стан для системи: подія jobs тут перемальовувала б сторінку без кінця
    if (counts) life();
  });
  await listen('tick', () => { if (scheduler.timer) scheduler.tick(); });
  // Вихід: спершу дописати дані на диск
  await listen('quit', async () => { await vfs.idle(); await call('exit_app', { code: 0 }); });
  await listen('update', ({ payload: version }) => {
    if (update === version) return;
    update = version;
    push('update', version);
  });
  const fresh = async () => { if (await rules.check()) push('rules'); };
  setTimeout(fresh, 15000);
  setInterval(fresh, 6 * 3600e3);
  // Автоматична копія раз на день; щогодини — бо застосунок може бути відкритий кілька днів. Про невдачу кажемо один раз
  let warned = false;
  const daily = () => snapshots.daily().catch((e) => {
    if (!warned) push('toast', `Не вдалося зробити автоматичну копію даних: ${e.message}`);
    warned = true;
  });
  if (!info.selftest) {
    setTimeout(daily, 5000);
    setInterval(daily, 3600e3);
  }
  changed();
  await call('core_ready');
  if (info.selftest) await selftest(info.selftest);
}

/** Самоперевірка збірки: бланк у PNG і PDF справжнім рушієм Windows, без даних людини. */
async function selftest(dir) {
  const { Court } = require('../engine/court');
  const { Docs } = require('../engine/docs');
  let code = 1;
  try {
    const mem = new Store(null);
    mem.data.settings.side = 'gov';
    Object.assign(mem.data.settings.profiles.gov, { name: 'Перевірка Збірки', passport: '1', position: 'kau', ministry: null });
    const docs = new Docs(mem, new Court(mem));
    const { doc } = docs.preview({ type: 'hr_hire', input: { person: { name: 'Тест Тестовий', passport: '2' }, to: 'trainee' } });
    const pngs = await host.render('png', doc);
    for (const [i, png] of pngs.entries()) await host.write(pathShim.join(dir, `sheet-${i + 1}.png`), Buffer.from(png, 'base64'));
    const [pdf] = await host.render('pdf', doc);
    await host.write(pathShim.join(dir, `sheet.pdf`), Buffer.from(pdf, 'base64'));
    const box = makeBox(await call('secrets'));
    if (box.open(box.lock('перевірка')) !== 'перевірка') throw new Error('шифрування');
    await host.write(pathShim.join(dir, `ok.txt`), `pages=${pngs.length}`);
    code = 0;
  } catch (e) {
    await host.write(pathShim.join(dir, `error.txt`), String(e?.stack ?? e)).catch(() => {});
  }
  await call('exit_app', { code });
}

start().catch(async (e) => {
  // Без ядра застосунок не працює: кожна дія інтерфейсу отримує пояснення замість очікування
  const error = `Застосунок не запустився: ${e?.message ?? e}`;
  await listen('call', ({ payload: { id } }) => call('reply', { id, value: { ok: false, error } }).catch(() => {}));
  await listen('quit', () => call('exit_app', { code: 0 }));
  await call('core_ready').catch(() => {});
  // Без вікна (автозапуск) такий застосунок не має висіти
  await call('lifecycle', { pending: 0, busy: false, autostart: false }).catch(() => {});
});
