// Шляхи для ядра — лише потрібне: Windows (\\), як path.win32 у Node, або macOS (/), як path.posix.
// Яка система, ядро дізнається від Rust під час запуску (setPosix) — до того шляхами ніхто не користується.
let posix = false;
export function setPosix(on) { posix = Boolean(on); }

const W = {
  sep: '\\',
  norm: (p) => String(p).replace(/\//g, '\\'),
  lead: (s) => s.match(/^(\\\\[^\\]+\\[^\\]+|[A-Za-z]:)?(\\)?/)[0],
  root: (d) => (/^[A-Za-z]:$/.test(d) ? `${d}\\` : d || '\\'),
};
const P = {
  sep: '/',
  norm: (p) => String(p),
  lead: (s) => (s.startsWith('/') ? '/' : ''),
  root: (d) => d || '/',
};
const os = () => (posix ? P : W);

export function normalize(p) {
  const o = os();
  const s = o.norm(p);
  const lead = o.lead(s);
  const out = [];
  for (const part of s.slice(lead.length).split(o.sep)) {
    if (!part || part === '.') continue;
    if (part === '..') { if (out.length && out.at(-1) !== '..') out.pop(); else if (!lead) out.push('..'); } else out.push(part);
  }
  return lead + out.join(o.sep) || '.';
}
export function join(...parts) {
  const o = os();
  return normalize(parts.filter((p) => p !== '' && p != null).map(o.norm).join(o.sep));
}
export function dirname(p) {
  const o = os();
  const s = normalize(p);
  const i = s.lastIndexOf(o.sep);
  if (i < 0) return '.';
  return o.root(s.slice(0, i));
}
export function basename(p, ext = '') {
  const b = normalize(p).split(os().sep).pop();
  return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b;
}
export function extname(p) {
  const b = basename(p);
  const i = b.lastIndexOf('.');
  return i > 0 ? b.slice(i) : '';
}
const api = {
  get sep() { return os().sep; }, join, normalize, dirname, basename, extname, setPosix,
};
export const win32 = api;
export const posixPath = api;
export default api;
