// Пакет правил: назви посад, назви й посилання на закони у видах документів, підказки полів, списки підстав і стандартні фрази.
// Пакет — дані, а не код: він лише замінює тексти поверх вбудованих і може сховати вид документа.
// Пакет підписує власник ключем Ed25519 (server/tools/sign-rules.mjs); застосунок перевіряє підпис вбудованим відкритим ключем.
const crypto = require('crypto');
const { POS, APPOINT, DELEGABLE } = require('./positions');
const text = require('./text');
const { TYPES, BY_KEY } = require('./doctypes');

// Відкритий ключ власника (32 байти, base64). Порожній — пакети вимкнено, усе вбудоване.
// Перед випуском: node server/tools/sign-rules.mjs --init і вставити сюди надрукований ключ.
const RULES_KEY = '';

// Дата цього випуску: пакети з id не новішим за неї складено для старішої версії, і все з них уже вбудовано (чи свідомо змінено).
// Такий пакет не діє, навіть збережений до оновлення застосунку. Оновлюйте на дату кожного випуску.
const BASE_ID = '2026-12-09';
const MAX_PACK = 200000;
const ID = /^(\d{4})-(\d{2})-(\d{2})(?:\.(\d{1,3}))?$/;
// DER-префікс відкритого ключа Ed25519 (SPKI): далі 32 байти самого ключа
const SPKI = Buffer.from('302a300506032b6570032100', 'hex');
const BAD = /[\u0000-\u0009\u000b-\u001f\u007f​-‏‪-‮⁦-⁩]/;
// Стандартні фрази документів: ключ пакета → вбудований текст
const PHRASES = { effective: text.effective, inForce: text.inForce };
const MAX = { title: 200, gen: 200, law: 600, label: 160, hint: 400, phrase: 600, option: 300, notes: 2000, lawName: 300 };

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
class PackError extends Error {}
const bad = (where, why) => { throw new PackError(`${where}: ${why}`); };

function str(v, max, where, multiline = false) {
  if (typeof v !== 'string') bad(where, 'має бути рядок');
  const s = v.replace(/\r\n/g, '\n').trim();
  if (!s) bad(where, 'порожньо');
  if (s.length > max) bad(where, `довше ${max} знаків`);
  if (BAD.test(s) || (!multiline && s.includes('\n'))) bad(where, 'недозволені символи');
  return s;
}
function strList(v, max, where, { min = 1, count = 100 } = {}) {
  if (!Array.isArray(v)) bad(where, 'має бути список');
  if (v.length < min || v.length > count) bad(where, `від ${min} до ${count} рядків`);
  const out = v.map((x, i) => str(x, max, `${where}[${i}]`));
  if (new Set(out).size !== out.length) bad(where, 'рядки повторюються');
  return out;
}
const obj = (v, where) => (isObject(v) ? v : bad(where, 'має бути об’єкт'));

/** id пакета «2026-12-09» або «2026-12-09.2» → порівнюване [дата, номер]; null — не id. */
function idKey(id) {
  const m = typeof id === 'string' ? id.match(ID) : null;
  if (!m) return null;
  const [, y, mo, d, n = '0'] = m;
  const date = new Date(Date.UTC(+y, +mo - 1, +d));
  if (date.getUTCFullYear() !== +y || date.getUTCMonth() !== +mo - 1 || date.getUTCDate() !== +d) return null;
  return [`${y}${mo}${d}`, Number(n)];
}
/** > 0 — a новіший за b. Непридатний id старший за будь-який. */
function compareIds(a, b) {
  const x = idKey(a);
  const y = idKey(b);
  if (!x || !y) return x ? 1 : y ? -1 : 0;
  return x[0] === y[0] ? x[1] - y[1] : x[0] < y[0] ? -1 : 1;
}

// Поля, що змінює пакет: де вони у вбудованих описах
const fieldsOf = (def, k) => def.fields.filter((f) => f.k === k);

/**
 * Перевірка пакета. Невідомі ключі (посада, вид, поле, якого в цій версії немає) пропускаються з попередженням:
 * пакет міг бути складений для новішої версії. Неправильний тип чи значення — увесь пакет відхиляється (PackError).
 * → { pack, warnings }: pack містить лише те, що ця версія застосує.
 */
function check(raw) {
  const warnings = [];
  const skip = (where, why = 'невідомо цій версії') => warnings.push(`${where}: ${why}, пропущено`);
  const p = obj(raw, 'пакет');
  if (p.v !== 1) bad('v', 'підтримується лише версія 1');
  if (!idKey(p.id)) bad('id', 'дата РРРР-ММ-ДД, можна з номером: 2026-12-09.2');
  const out = { v: 1, id: p.id, notes: p.notes === undefined ? '' : str(p.notes, MAX.notes, 'notes', true), positions: {}, types: {}, laws: {}, phrases: {} };
  for (const k of Object.keys(p)) if (!['v', 'id', 'notes', 'positions', 'types', 'laws', 'phrases'].includes(k)) skip(k);

  for (const [k, v] of Object.entries(p.positions === undefined ? {} : obj(p.positions, 'positions'))) {
    const at = `positions.${k}`;
    const o = obj(v, at);
    if (!Object.hasOwn(POS, k)) { skip(at); continue; }
    const x = {};
    if (o.title !== undefined) x.title = str(o.title, MAX.title, `${at}.title`);
    if (o.titleGen !== undefined) x.gen = str(o.titleGen, MAX.gen, `${at}.titleGen`);
    if (o.appointLaw !== undefined) { if (Object.hasOwn(APPOINT, k)) x.appointLaw = str(o.appointLaw, MAX.law, `${at}.appointLaw`); else skip(`${at}.appointLaw`); }
    if (o.delegateLaw !== undefined) { if (Object.hasOwn(DELEGABLE, k)) x.delegateLaw = str(o.delegateLaw, MAX.law, `${at}.delegateLaw`); else skip(`${at}.delegateLaw`); }
    for (const f of Object.keys(o)) if (!['title', 'titleGen', 'appointLaw', 'delegateLaw'].includes(f)) skip(`${at}.${f}`);
    if (Object.keys(x).length) out.positions[k] = x;
  }

  for (const [k, v] of Object.entries(p.types === undefined ? {} : obj(p.types, 'types'))) {
    const at = `types.${k}`;
    const o = obj(v, at);
    const def = Object.hasOwn(BY_KEY, k) ? BY_KEY[k] : null;
    if (!def || k === 'act') { skip(at, k === 'act' ? 'службовий вид' : undefined); continue; }
    const x = {};
    if (o.title !== undefined) x.title = str(o.title, MAX.title, `${at}.title`);
    if (o.law !== undefined) x.law = str(o.law, MAX.law, `${at}.law`);
    if (o.disabled !== undefined) {
      if (typeof o.disabled !== 'boolean') bad(`${at}.disabled`, 'true або false');
      if (o.disabled) x.disabled = true;
    }
    const fields = {};
    for (const [fk, fv] of Object.entries(o.fields === undefined ? {} : obj(o.fields, `${at}.fields`))) {
      const fat = `${at}.fields.${fk}`;
      const fo = obj(fv, fat);
      const found = fieldsOf(def, fk);
      if (!found.length || fk.startsWith('_')) { skip(fat); continue; }
      const y = {};
      if (fo.label !== undefined) y.label = str(fo.label, MAX.label, `${fat}.label`);
      if (fo.hint !== undefined) y.hint = str(fo.hint, MAX.hint, `${fat}.hint`);
      // Варіанти вибору — лише в списках, позначених data: від їхнього значення не залежить код, воно тільки потрапляє в текст
      if (fo.options !== undefined) {
        if (found.every((f) => f.data && ['sel', 'checks'].includes(f.type))) y.options = strList(fo.options, MAX.option, `${fat}.options`, { count: 60 });
        else skip(`${fat}.options`, 'від цього списку залежить код, його змінює лише новий випуск');
      }
      // Підказки до текстового поля: вписати все одно можна будь-що
      if (fo.suggest !== undefined) {
        if (found.every((f) => Array.isArray(f.suggest))) y.suggest = strList(fo.suggest, MAX.option, `${fat}.suggest`, { min: 0, count: 100 });
        else skip(`${fat}.suggest`, 'у поля немає підказок');
      }
      for (const f of Object.keys(fo)) if (!['label', 'hint', 'options', 'suggest'].includes(f)) skip(`${fat}.${f}`);
      if (Object.keys(y).length) fields[fk] = y;
    }
    if (Object.keys(fields).length) x.fields = fields;
    for (const f of Object.keys(o)) if (!['title', 'law', 'disabled', 'fields'].includes(f)) skip(`${at}.${f}`);
    if (Object.keys(x).length) out.types[k] = x;
  }

  for (const [k, v] of Object.entries(p.laws === undefined ? {} : obj(p.laws, 'laws'))) {
    if (!Object.hasOwn(text.L, k)) { skip(`laws.${k}`); continue; }
    out.laws[k] = str(v, MAX.lawName, `laws.${k}`);
  }
  for (const [k, v] of Object.entries(p.phrases === undefined ? {} : obj(p.phrases, 'phrases'))) {
    if (!Object.hasOwn(PHRASES, k)) { skip(`phrases.${k}`); continue; }
    out.phrases[k] = str(v, MAX.phrase, `phrases.${k}`);
  }
  return { pack: out, warnings };
}

// ---------- підпис ----------
function publicKey(key) {
  const raw = Buffer.from(String(key ?? ''), 'base64');
  if (raw.length !== 32) return null;
  try { return crypto.createPublicKey({ key: Buffer.concat([SPKI, raw]), format: 'der', type: 'spki' }); } catch { return null; }
}

/** Чи новіший пакет за цей випуск: старіший не діє (див. BASE_ID). */
const fresh = (id) => compareIds(id, BASE_ID) > 0;

/** Підписаний пакет { pack: рядок JSON, sig: base64 } → { pack, warnings } або null: підпис чужий, пакет пошкоджений чи не новіший за BASE_ID. */
function open(signed, key = RULES_KEY) {
  const pub = publicKey(key);
  if (!pub || !isObject(signed) || typeof signed.pack !== 'string' || typeof signed.sig !== 'string') return null;
  if (signed.pack.length > MAX_PACK || !/^[A-Za-z0-9+/]{86}==$/.test(signed.sig)) return null;
  try {
    if (!crypto.verify(null, Buffer.from(signed.pack, 'utf8'), pub, Buffer.from(signed.sig, 'base64'))) return null;
    const got = check(JSON.parse(signed.pack));
    return fresh(got.pack.id) ? got : null;
  } catch {
    return null;
  }
}

/** Для інструмента власника й перевірок: підписати рядок пакета закритим ключем (KeyObject або PEM). */
const signPack = (packText, privateKey) => crypto.sign(null, Buffer.from(packText, 'utf8'), privateKey).toString('base64');

// ---------- застосування ----------
// Вбудоване, як воно було до будь-якого пакета: повернення — завжди до цього знімка
const own = (o, k) => ({ has: Object.hasOwn(o, k), v: o[k] });
const BASE = {
  pos: Object.fromEntries(Object.entries(POS).map(([k, p]) => [k, { title: p.title, gen: own(p, 'gen') }])),
  appoint: Object.fromEntries(Object.entries(APPOINT).map(([k, a]) => [k, a.law])),
  delegate: Object.fromEntries(Object.entries(DELEGABLE).map(([k, d]) => [k, d.law])),
  laws: { ...text.L },
  types: TYPES.map((def) => ({ def, title: def.title, law: def.law, hidden: own(def, 'hidden'), fields: def.fields.map((f) => ({ f, label: own(f, 'label'), hint: own(f, 'hint'), options: own(f, 'options'), suggest: own(f, 'suggest') })) })),
};
const put = (o, k, x) => { if (x.has) o[k] = x.v; else delete o[k]; };

let active = null;
// Заміни стандартних фраз: [вбудований текст, новий]
let swaps = [];

function reset() {
  for (const [k, b] of Object.entries(BASE.pos)) { POS[k].title = b.title; put(POS[k], 'gen', b.gen); }
  for (const [k, law] of Object.entries(BASE.appoint)) APPOINT[k].law = law;
  for (const [k, law] of Object.entries(BASE.delegate)) DELEGABLE[k].law = law;
  Object.assign(text.L, BASE.laws);
  for (const t of BASE.types) {
    Object.assign(t.def, { title: t.title, law: t.law });
    put(t.def, 'hidden', t.hidden);
    for (const x of t.fields) for (const k of ['label', 'hint', 'options', 'suggest']) put(x.f, k, x[k]);
  }
  active = null;
  swaps = [];
}

/**
 * Поверх вбудованого: pack — перевірений check(). null — лише вбудоване.
 * Будь-яка помилка повертає все вбудоване: документи складаються завжди. → true, якщо пакет застосовано.
 */
function apply(pack) {
  reset();
  if (!pack) return false;
  try {
    for (const [k, x] of Object.entries(pack.positions ?? {})) {
      if (!Object.hasOwn(POS, k)) continue;
      if (x.title) POS[k].title = x.title;
      if (x.gen) POS[k].gen = x.gen;
      if (x.appointLaw && Object.hasOwn(APPOINT, k)) APPOINT[k].law = x.appointLaw;
      if (x.delegateLaw && Object.hasOwn(DELEGABLE, k)) DELEGABLE[k].law = x.delegateLaw;
    }
    // Назви посад у списках вибору (поле «Посада» тощо), якщо там стоїть вбудована назва
    for (const t of BASE.types) {
      for (const f of t.def.fields) {
        if (!Array.isArray(f.options) || !f.options.some((o) => pack.positions?.[o.v]?.title && o.l === BASE.pos[o.v]?.title)) continue;
        f.options = f.options.map((o) => (pack.positions?.[o.v]?.title && o.l === BASE.pos[o.v]?.title ? { ...o, l: pack.positions[o.v].title } : o));
      }
    }
    for (const [k, x] of Object.entries(pack.types ?? {})) {
      const def = Object.hasOwn(BY_KEY, k) ? BY_KEY[k] : null;
      if (!def || k === 'act') continue;
      if (x.title) def.title = x.title;
      if (x.law) def.law = x.law;
      if (x.disabled) def.hidden = true;
      for (const [fk, y] of Object.entries(x.fields ?? {})) {
        for (const f of fieldsOf(def, fk)) {
          if (y.label) f.label = y.label;
          if (y.hint) f.hint = y.hint;
          if (y.options && f.data) f.options = y.options.map((s) => ({ v: s, l: s }));
          if (y.suggest && Array.isArray(f.suggest)) f.suggest = [...y.suggest];
        }
      }
    }
    for (const [k, v] of Object.entries(pack.laws ?? {})) if (Object.hasOwn(text.L, k)) text.L[k] = v;
    swaps = Object.entries(pack.phrases ?? {}).filter(([k]) => Object.hasOwn(PHRASES, k)).map(([k, v]) => [PHRASES[k], v]);
    active = pack;
    return true;
  } catch {
    reset();
    return false;
  }
}

/** Стандартні фрази в готовому тексті документа: вбудовані → з пакета. Заміна — функцією, щоб «$&», «$1» у тексті пакета лишалися як є. */
const phrases = (s) => (swaps.length ? swaps.reduce((t, [from, to]) => t.replaceAll(from, () => to), s) : s);
const current = () => active;

module.exports = { RULES_KEY, BASE_ID, MAX_PACK, fresh, PHRASES, PackError, check, open, signPack, apply, reset, phrases, current, compareIds, idKey };
