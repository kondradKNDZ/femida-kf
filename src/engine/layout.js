// Ручне розташування на аркуші: зсуви, розміри й тексти окремих елементів, власні написи, додаткові аркуші.
// Одиниця — піксель аркуша шириною 794 px. Чуже й пошкоджене відкидається.
const { clean, LONG } = require('./util');

const KEY = /^[a-z][\w~]{0,23}$/i;
const ALIGN = ['left', 'center', 'right', 'justify'];

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const num = (v, lo, hi) => (Number.isFinite(v) ? Math.round(Math.min(hi, Math.max(lo, v)) * 100) / 100 : undefined);

function style(x, text) {
  const out = {
    size: num(x.size, 6, 120), w: num(x.w, 10, 794), s: num(x.s, 0.1, 8), align: ALIGN.includes(x.align) ? x.align : undefined,
    bold: typeof x.bold === 'boolean' ? x.bold : undefined, italic: typeof x.italic === 'boolean' ? x.italic : undefined,
    color: /^#[0-9a-f]{6}$/i.test(x.color ?? '') ? x.color : undefined, hide: x.hide === true ? true : undefined,
  };
  if (typeof x.text === 'string') out.text = text(clean(x.text, LONG));
  // Початковий текст: за ним абзац упізнається, коли форма додає чи прибирає абзаци перед ним
  if (typeof x.was === 'string') out.was = clean(x.was, LONG);
  return out;
}
const tidy = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== 0));

/** text — обробка написів (у документах немає посилань). Повертає null, якщо нічого не змінено. */
function cleanLayout(raw, text = (s) => s) {
  if (!isObject(raw)) return null;
  const items = {};
  for (const [k, x] of Object.entries(isObject(raw.items) ? raw.items : {}).slice(0, 600)) {
    if (!KEY.test(k) || !isObject(x)) continue;
    const v = tidy({ dx: num(x.dx, -900, 900), dy: num(x.dy, -1300, 1300), dp: num(Math.round(x.dp), -99, 99), ...style(x, text) });
    if (Object.keys(v).some((y) => y !== 'was')) items[k] = v;
  }
  const extra = (Array.isArray(raw.extra) ? raw.extra : []).filter((x) => isObject(x) && KEY.test(x.id ?? '')).slice(0, 60)
    .map((x) => ({ id: x.id, page: num(Math.round(x.page), 0, 99) ?? 0, x: num(x.x, -800, 794) ?? 0, y: num(x.y, -1100, 1123) ?? 0, ...tidy(style({ text: '', ...x, hide: false }, text)), text: text(clean(x.text, LONG)) }));
  const add = num(Math.round(raw.add), 0, 20) ?? 0;
  return Object.keys(items).length || extra.length || add ? { items, extra, add } : null;
}

/** Зразок для наступних документів: без абзаців і текстів — вони щоразу інші. */
function templateOf(raw) {
  const l = cleanLayout(raw);
  if (!l) return null;
  const items = Object.fromEntries(Object.entries(l.items).filter(([k]) => !/^p\d/.test(k)).map(([k, { text, was, ...x }]) => [k, x]).filter(([, x]) => Object.keys(x).length));
  return cleanLayout({ items, extra: l.extra, add: 0 });
}

module.exports = { cleanLayout, templateOf };
