// Зразок для бібліотеки: документ без імен, паспортів, дат і посилань на довідники. Замість них — «……».
// Чужий зразок проходить той самий відбір: у форму потрапляють лише відомі поля цього виду.
const { BY_KEY } = require('./doctypes');
const { GAP, noLinks } = require('./docs');
const { templateOf } = require('./layout');
const { clean, amount, LONG } = require('./util');

const KEEP = ['text', 'area', 'num', 'money', 'sel', 'checks', 'bool'];
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

const shareable = (f) => KEEP.includes(f.type) || (f.type === 'list' && f.fields.some(shareable));
/** Поля, які входять у зразок. */
const sampleFields = (fields) => fields.filter(shareable).map((f) => (f.type === 'list' ? { ...f, fields: sampleFields(f.fields) } : f));

function pick(fields, input, text) {
  const out = {};
  for (const f of sampleFields(fields)) {
    const v = isObject(input) ? input[f.k] : undefined;
    if (v === undefined || v === null || v === '') continue;
    if (f.type === 'list') out[f.k] = (Array.isArray(v) ? v : []).slice(0, f.maxRows ?? 20).map((r) => pick(f.fields, r, text));
    else if (f.type === 'checks') out[f.k] = (Array.isArray(v) ? v : []).map(String).filter((x) => f.options.some((o) => o.v === x));
    else if (f.type === 'sel') { if (f.options.some((o) => o.v === String(v))) out[f.k] = String(v); }
    else if (f.type === 'bool') out[f.k] = v === true || v === 'true' || v === 'on' || v === 1;
    else if (f.type === 'text' || f.type === 'area') out[f.k] = text(clean(v, f.max ?? LONG));
    else if (f.type === 'money') { if (amount(v) !== null) out[f.k] = amount(v); }
    else if (Number.isFinite(Number(v))) out[f.k] = Number(v);
  }
  return out;
}

/** text — обробка кожного напису. */
function sample(type, raw, text = (s) => s) {
  const def = BY_KEY[type];
  if (!def || !isObject(raw)) return null;
  const tidy = (s) => noLinks(text(s));
  const o = raw.override;
  const layout = templateOf(raw.layout);
  if (layout) layout.extra = layout.extra.map(({ was, ...x }) => ({ ...x, text: tidy(x.text) }));
  return {
    input: pick(def.fields, raw.input, tidy), layout,
    // Посада під підписом — завжди того, хто підписує
    override: isObject(o) ? { on: true, head1: tidy(clean(o.head1, 80)), head2: tidy(clean(o.head2, 120)), title: tidy(clean(o.title, LONG)), body: tidy(clean(o.body, LONG)), signerTitle: '' } : null,
  };
}

// ---------- приховування імен ----------
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Слово в будь-якому відмінку: незмінний початок і до чотирьох літер закінчення
const stem = (w) => (w.length < 4 ? esc(w) : `${esc(w.slice(0, w.length > 5 ? -2 : -1))}[\\p{L}’']{0,4}`);
const whole = (body) => new RegExp(`(?<![\\p{L}\\d])(?:${body})(?![\\p{L}\\d])`, 'gu');

/** Імена та номери паспортів, відомі застосунку, стають пропусками. people: [{ name, passport }] */
function hide(people) {
  const rules = [];
  const last = [];
  for (const p of people) {
    const words = clean(p?.name, 80).split(/\s+/).filter((w) => /\p{L}/u.test(w));
    // Орган чи установа — не ім’я
    if (words.length > 3 || words.includes('NG')) continue;
    if (words.length > 1) rules.push(whole(`${words.map(stem).join('\\s+')}|${[...words].reverse().map(stem).join('\\s+')}`));
    const name = words.at(-1) ?? '';
    if (name.length > 4) last.push(whole(stem(name)));
    if (/^\d{3,7}$/.test(p?.passport ?? '')) last.push(whole(p.passport));
  }
  return (s) => [...rules, ...last].reduce((t, r) => t.replace(r, GAP), s).replace(/(паспорт\p{L}*[\s:]*(?:серії\s+)?(?:номер\p{L}*|№|N|#)?[\s:№#]*)\d{1,7}/giu, `$1${GAP}`);
}

/** Усі, кого названо в полях документа: { name, passport } на будь-якій глибині. */
function citizens(value) {
  if (Array.isArray(value)) return value.flatMap(citizens);
  if (!isObject(value)) return [];
  return [...(typeof value.name === 'string' ? [{ name: value.name, passport: String(value.passport ?? '') }] : []), ...Object.values(value).flatMap(citizens)];
}

module.exports = { sample, sampleFields, hide, citizens };
