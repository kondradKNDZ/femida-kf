// Застосунок без Windows і без Rust: справжні інтерфейс і ядро (src/ui, core.bundle.js) у Chromium, а команди Rust
// (src-tauri/src/*.rs) — тут, на Node, з тими ж назвами й відповідями. Файли — у тимчасовій теці під виглядом диска C:\t.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { chromium } = require('playwright');
const { fakeOAuth } = require('./fake-oauth');

const UI = path.join(__dirname, '..', 'src', 'ui');
const ORIGIN = 'http://tauri.localhost';
const ROOT = 'C:\\t';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.woff2': 'font/woff2' };

// Підробка window.__TAURI__ у кожній сторінці: invoke іде в Node, події приходять з Node
const INIT = `Object.freeze(Object.prototype); // як freezePrototype у tauri.conf.json
(() => {
  const handlers = new Map();
  let next = 1;
  window.__tauriEmit = (name, payload) => { for (const fn of [...(handlers.get(name) ?? new Map()).values()]) fn({ event: name, payload }); };
  window.__TAURI__ = {
    core: { invoke: (cmd, args) => window.__tauriInvoke(cmd, args ?? {}).then((r) => { if (r && r.__error !== undefined) throw r.__error; return r?.value; }) },
    event: { listen: async (name, fn) => { const id = next++; if (!handlers.has(name)) handlers.set(name, new Map()); handlers.get(name).set(id, fn); return () => handlers.get(name).delete(id); } },
  };
  // Події тут і так адресні (кожна сторінка — своє вікно)
  window.__TAURI__.webviewWindow = { getCurrentWebviewWindow: () => ({ listen: window.__TAURI__.event.listen }) };
})();`;

async function launch({ dir, version = '2.0.0', headless = true, selftest = null } = {}) {
  const real = (p) => {
    const s = String(p);
    if (!s.toLowerCase().startsWith(ROOT.toLowerCase())) throw new Error(`EACCES: поза тестовою текою: ${s}`);
    return path.join(dir, ...s.slice(ROOT.length).split('\\').filter(Boolean));
  };
  const win = (...parts) => [ROOT, ...parts].join('\\');
  for (const d of ['data', 'docs', 'tmp']) fs.mkdirSync(path.join(dir, d), { recursive: true });

  const browser = await chromium.launch({ headless });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await context.route(`${ORIGIN}/**`, async (route) => {
    const file = path.normalize(path.join(UI, decodeURIComponent(new URL(route.request().url()).pathname)));
    if (!file.startsWith(UI + path.sep) || !MIME[path.extname(file)] || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, headers: { 'Content-Type': MIME[path.extname(file)] }, body: fs.readFileSync(file) });
  });
  await context.addInitScript(INIT);

  const pages = new Map();
  const labelOf = (page) => [...pages].find(([, p]) => p === page)?.[0];
  const emit = (label, name, payload) => pages.get(label)?.evaluate(([n, p]) => window.__tauriEmit(n, p), [name, payload ?? null]).catch(() => {});

  // Що застосунок зробив у системі: для перевірок
  const sys = {
    opened: [], revealed: [], notes: [], clipboard: { text: '', png: null, files: [] }, drags: new Map(), life: {}, installed: 0,
    dialogs: [], // наступні відповіді діалогів (шлях або null)
    net: null, // async (req) → { status, body }
    problems: [],
  };
  const calls = new Map();
  let nextCall = 1;
  let readyResolve;
  const ready = new Promise((r) => { readyResolve = r; });
  const oauth = fakeOAuth();
  const key = crypto.randomBytes(32).toString('base64');
  let sheetNo = 0;
  const sheets = new Map();

  const only = (label, want) => { if (label !== want && !(want === 'sheet' && label?.startsWith('sheet-'))) throw new Error('EPERM: команда недоступна цьому вікну'); };
  const ioErr = (e) => new Error(`${e.code ?? 'EIO'}: ${e.message}`);
  const commands = {
    // інтерфейс
    async call(label, { name, arg }) {
      only(label, 'main');
      await ready;
      const id = nextCall++;
      const answer = new Promise((r) => calls.set(id, r));
      await emit('core', 'call', { id, name, arg });
      return answer;
    },
    drag(label, { id }) { only(label, 'main'); sys.dragged = sys.drags.get(id) ?? null; },
    async close_ready(label) { only(label, 'main'); await pages.get('main')?.close(); pages.delete('main'); },
    // ядро
    core_ready(label) { only(label, 'core'); readyResolve(); },
    reply(label, { id, value }) { only(label, 'core'); calls.get(id)?.(value); calls.delete(id); },
    push(label, { name, arg }) {
      only(label, 'core');
      if (!['jobs', 'open', 'update', 'rules', 'toast'].includes(name)) throw new Error('Невідома подія.');
      return emit('main', name, arg);
    },
    lifecycle(label, a) { only(label, 'core'); sys.life = a; },
    paths(label) { only(label, 'core'); return { userData: win('data'), documents: win('docs'), temp: win('tmp', 'ng-femida'), version, packaged: false, os: 'Windows 10.0.26100 x86_64', selftest }; },
    fs_preload(label) {
      only(label, 'core');
      const files = {};
      const take = (...p) => { const f = path.join(dir, 'data', ...p); if (fs.existsSync(f)) files[win('data', ...p)] = fs.readFileSync(f).toString('base64'); };
      take('femida.json'); take('femida.json.bak');
      if (fs.existsSync(path.join(dir, 'data', 'assets'))) for (const f of fs.readdirSync(path.join(dir, 'data', 'assets'))) take('assets', f);
      return { dir: win('data'), files, busy: [] };
    },
    secrets(label) { only(label, 'core'); return { key, legacy: null }; },
    fs_read(label, { path: p, base64 }) { only(label, 'core'); try { const b = fs.readFileSync(real(p)); return base64 ? b.toString('base64') : b.toString('utf8'); } catch (e) { throw ioErr(e); } },
    fs_write(label, { args }) {
      only(label, 'core');
      const f = real(args.path);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      try { fs.writeFileSync(f, args.base64 ? Buffer.from(args.data, 'base64') : args.data); } catch (e) { throw ioErr(e); }
    },
    fs_exists(label, { path: p }) { only(label, 'core'); try { return fs.existsSync(real(p)); } catch { return false; } },
    fs_mkdir(label, { path: p }) { only(label, 'core'); fs.mkdirSync(real(p), { recursive: true }); },
    fs_rename(label, { from, to }) { only(label, 'core'); try { fs.renameSync(real(from), real(to)); } catch (e) { throw ioErr(e); } },
    fs_copy(label, { from, to }) { only(label, 'core'); try { fs.copyFileSync(real(from), real(to)); } catch (e) { throw ioErr(e); } },
    fs_remove(label, { path: p }) { only(label, 'core'); fs.rmSync(real(p), { recursive: true, force: true }); },
    fs_list(label, { path: p }) { only(label, 'core'); try { return fs.readdirSync(real(p)); } catch { return []; } },
    async net(label, { req }) {
      only(label, 'core');
      const url = new URL(req.url);
      if (url.protocol !== 'https:' || !['discord.com', 'discordapp.com', 'ptb.discord.com', 'canary.discord.com', 'ng-femida-library.nghelper-app.workers.dev'].includes(url.hostname)) throw new Error('ERR_BLOCKED_BY_CLIENT: адреса поза дозволеними');
      if (!sys.net) throw new Error('ERR_INTERNET_DISCONNECTED: немає мережі');
      return sys.net(req);
    },
    dialog_folder(label) { only(label, 'core'); return sys.dialogs.shift() ?? null; },
    dialog_save(label) { only(label, 'core'); return sys.dialogs.shift() ?? null; },
    dialog_open(label) { only(label, 'core'); return sys.dialogs.shift() ?? null; },
    open_url(label, { url }) {
      only(label, 'core');
      if (!/^(https|discord):/.test(url)) throw new Error('Неправильна адреса.');
      sys.opened.push(url);
      return sys.onOpen?.(url);
    },
    open_path(label, { path: p }) { only(label, 'core'); sys.opened.push(p); return ''; },
    reveal(label, { path: p }) { only(label, 'core'); sys.revealed.push(p); },
    has_protocol(label) { only(label, 'core'); return false; },
    clip_text(label, { text }) { only(label, 'core'); sys.clipboard.text = text; },
    clip_png(label, { png }) { only(label, 'core'); sys.clipboard.png = Buffer.from(png, 'base64'); },
    clip_files(label, { files }) { only(label, 'core'); sys.clipboard.files = files; return true; },
    prepare_drag(label, { id, files }) { only(label, 'core'); sys.drags.clear(); sys.drags.set(id, files); },
    notify(label, a) { only(label, 'core'); sys.notes.push(a); },
    async render(label, { kind, doc }) {
      only(label, 'core');
      const name = `sheet-${++sheetNo}`;
      const page = await context.newPage();
      await page.setViewportSize({ width: 794, height: 1123 });
      pages.set(name, page);
      const drawn = new Promise((r) => sheets.set(`${name}:drawn`, r));
      const shown = new Promise((r) => sheets.set(`${name}:ready`, r));
      try {
        await page.goto(`${ORIGIN}/sheet.html`);
        await shown;
        await emit(name, 'draw', doc);
        const ys = await drawn;
        if (!ys.length) throw new Error('Не вдалося сформувати бланк.');
        if (kind === 'pdf') return [(await page.pdf({ printBackground: true, preferCSSPageSize: true, margin: { top: 0, bottom: 0, left: 0, right: 0 } })).toString('base64')];
        const out = [];
        // Як render.rs: знімок через DevTools, удвічі більший за аркуш
        const cdp = await page.context().newCDPSession(page);
        for (const y of ys) out.push((await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y, width: 794, height: 1123, scale: 2 } })).data);
        return out;
      } finally {
        pages.delete(name);
        await page.close();
      }
    },
    sheet_ready(label) { only(label, 'sheet'); sheets.get(`${label}:ready`)?.(); },
    sheet_drawn(label, { ys }) { only(label, 'sheet'); sheets.get(`${label}:drawn`)?.(ys); },
    oauth_listen(label, { stateToken }) { only(label, 'core'); return oauth.oauthListen(stateToken); },
    oauth_code(label, { port }) { only(label, 'core'); return oauth.oauthCode(port).catch((e) => { throw new Error(e.message); }); },
    oauth_stop(label, { port }) { only(label, 'core'); return oauth.oauthStop(port); },
    install_update(label) { only(label, 'core'); sys.installed += 1; },
    autostart(label) { only(label, 'core'); },
    exit_app(label, { code }) { only(label, 'core'); sys.exited = code; },
  };

  await context.exposeBinding('__tauriInvoke', async ({ page }, cmd, args) => {
    const label = labelOf(page);
    try {
      if (!Object.hasOwn(commands, cmd)) throw new Error(`Команди ${cmd} немає`);
      return { value: await commands[cmd](label, args) };
    } catch (e) {
      return { __error: String(e?.message ?? e) };
    }
  });

  const watch = (label, page) => {
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) sys.problems.push(`${label}: ${m.text()}`); });
    page.on('pageerror', (e) => sys.problems.push(`${label}: ${e.message}`));
  };
  const core = await context.newPage();
  pages.set('core', core);
  watch('core', core);
  await core.goto(`${ORIGIN}/core.html`);
  await ready;

  async function openMain(hash = '') {
    const page = await context.newPage();
    pages.set('main', page);
    watch('main', page);
    await page.goto(`${ORIGIN}/index.html${hash}`);
    return page;
  }
  const main = await openMain();
  /** Закрити вікно, як хрестиком: інтерфейс зберігає чернетку й закривається сам. */
  const closeMain = async () => { const p = pages.get('main'); await emit('main', 'closing', null); for (let i = 0; i < 100 && !p.isClosed(); i += 1) await new Promise((r) => { setTimeout(r, 30); }); };
  /** Подія від Rust до ядра (tick, update). */
  const toCore = (name, payload) => emit('core', name, payload);
  return { browser, context, core, main, openMain, closeMain, toCore, sys, win, real, stop: () => browser.close() };
}

module.exports = { launch, ROOT };
