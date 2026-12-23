// Файли даних для ядра (лише те, чим користується Store). Під час запуску Rust віддає femida.json, .bak і зображення;
// далі читання — з пам’яті, а записи йдуть на диск у фоні строго по черзі (той самий порядок: тимчасовий файл → перейменування).
import { Buffer } from 'buffer';
import { normalize } from './path.js';

const files = new Map();
const busy = new Set();
let host = null;
let tail = Promise.resolve();
let failed = () => {};

const key = (p) => normalize(p).toLowerCase();
const err = (code, p) => Object.assign(new Error(`${code}: ${p}`), { code });

/** preload: { files: { шлях: base64 }, busy: [шлях] } від Rust. onError(e) — запис не вдався. */
export function init(h, preload, onError) {
  host = h;
  failed = onError ?? failed;
  for (const [p, b64] of Object.entries(preload.files ?? {})) files.set(key(p), Buffer.from(b64, 'base64'));
  for (const p of preload.busy ?? []) busy.add(key(p));
}

function enqueue(job) {
  tail = tail.then(job).catch((e) => failed(e));
  return tail;
}

/** Усі записи завершено (перед оновленням чи виходом). */
export const idle = () => tail;

export function existsSync(p) { return files.has(key(p)) || busy.has(key(p)); }

export function readFileSync(p, enc) {
  const k = key(p);
  if (busy.has(k)) throw err('EBUSY', p);
  const b = files.get(k);
  if (!b) throw err('ENOENT', p);
  return typeof enc === 'string' || enc?.encoding ? b.toString(enc?.encoding ?? enc) : Buffer.from(b);
}

// Тимчасові файли (*.tmp), які Store записує й одразу перейменовує, на диск окремо не йдуть: перейменування стає
// одним атомарним записом у Rust (тимчасовий файл, fsync, перейменування). Невдалий запис не підмінить справний файл
const pending = new Map();
const isTmp = (p) => /\.tmp$/i.test(String(p));

const put = (p, data) => {
  const buf = Buffer.from(data);
  if (isTmp(p)) { pending.set(key(p), buf); return; }
  files.set(key(p), buf);
  busy.delete(key(p));
  enqueue(() => host.write(p, buf, true));
};

export function writeFileSync(target, data) {
  if (target && typeof target === 'object') { target.data = data; return; }
  put(target, data);
}
export function openSync(p) { return { path: p, data: Buffer.alloc(0) }; }
export function fsyncSync() {}
export function closeSync(fd) { put(fd.path, fd.data); }
export function renameSync(a, b) {
  // Файл, який під час запуску не вдалося прочитати, не замінюється навмання (так само кидала помилку й версія 1.x)
  if (busy.has(key(b))) throw err('EBUSY', b);
  const tmp = pending.get(key(a));
  if (tmp) {
    pending.delete(key(a));
    files.set(key(b), tmp);
    enqueue(() => host.write(b, tmp, true));
    return;
  }
  if (busy.has(key(a))) throw err('EBUSY', a);
  if (!files.has(key(a))) throw err('ENOENT', a);
  files.set(key(b), files.get(key(a)));
  files.delete(key(a));
  enqueue(() => host.rename(a, b));
}
export function copyFileSync(a, b) {
  if (!files.has(key(a))) throw err('ENOENT', a);
  files.set(key(b), files.get(key(a)));
  enqueue(() => host.copy(a, b));
}
export function mkdirSync(p) { enqueue(() => host.mkdir(p)); }
export function rmSync() {}

export default { init, idle, existsSync, readFileSync, writeFileSync, openSync, fsyncSync, closeSync, renameSync, copyFileSync, mkdirSync, rmSync };
