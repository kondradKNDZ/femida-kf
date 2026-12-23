// Документи інших посадових осіб для кадрового реєстру: їх не підписували в цьому застосунку, тож людина вносить
// лише суть — хто, що, коли, яким документом. Аудит тоді бачить увесь склад, а не тільки власний журнал.
const { REPRIMANDS } = require('./positions');
const { LABEL, KINDS } = require('./registry');
const { clean, must, kyivTime, normPassport, PASSPORT_RE } = require('./util');

const MAX_ROWS = 2000;
/** Що питає форма для кожної події: post — посада (для прийняття й призначення — нова, інакше — теперішня). */
const NEEDS = {
  hire: ['post'], appoint: ['post'], reprimand: ['post', 'level'], remark: ['post'], lift: ['ref'], cancel: ['ref'],
  suspend: ['post', 'hours'], dismiss: ['post'], blacklist: ['days'], unblacklist: [], award: [],
};

/** Дата з таблиці чи форми: 17.12.2026 [14:30], 2026-12-17 [14:30] або число мілісекунд. */
function parseDate(raw) {
  if (Number.isFinite(raw)) return raw;
  const s = String(raw ?? '').trim();
  let m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})(?:[ T,]+(\d{1,2}):(\d{2}))?$/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return valid(y, +m[2], +m[1]) ? kyivTime(y, +m[2], +m[1], m[4] ? +m[4] : 12, m[5] ? +m[5] : 0) : null;
  }
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (m) return valid(+m[1], +m[2], +m[3]) ? kyivTime(+m[1], +m[2], +m[3], m[4] ? +m[4] : 12, m[5] ? +m[5] : 0) : null;
  return null;
}
const valid = (y, mo, d) => y >= 2000 && y <= 2099 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31;

/** Подія з тексту таблиці: «Догана», «сувора догана», «звільнення», «виключення з ЧС» тощо. */
function kindOf(raw) {
  const s = String(raw ?? '').toLowerCase();
  if (KINDS.includes(s)) return { kind: s };
  const has = (...w) => w.some((x) => s.includes(x));
  if (has('чорн', 'чс')) return { kind: has('виключ', 'зняття', 'вилуч') ? 'unblacklist' : 'blacklist' };
  if (has('скасув')) return { kind: 'cancel' };
  if (has('зняття', 'зняти', 'знято')) return { kind: 'lift' };
  if (has('сувор')) return { kind: 'reprimand', level: 'strict' };
  if (has('доган')) return { kind: 'reprimand', level: 'written' };
  if (has('зауваж')) return { kind: 'remark' };
  if (has('відсторон')) return { kind: 'suspend' };
  if (has('звільн')) return { kind: 'dismiss' };
  if (has('прийн', 'прийом')) return { kind: 'hire' };
  if (has('признач', 'перевед', 'підвищ', 'пониж')) return { kind: 'appoint' };
  if (has('нагор', 'подяк', 'грамот')) return { kind: 'award' };
  return null;
}

/** Запис, перевірений і очищений; side — орган, у реєстрі якого він лежить. */
function normalizeOutside(input, side) {
  const x = input && typeof input === 'object' ? input : {};
  const kind = KINDS.includes(x.kind) ? x.kind : '';
  must(kind, 'Оберіть, що сталося: прийняття, догана, звільнення…');
  const name = clean(x.name, 80).replace(/\s+/g, ' ');
  must(name, 'Вкажіть ім’я та прізвище.');
  const passport = normPassport(clean(x.passport, 20));
  must(!passport || PASSPORT_RE.test(passport), 'Номер паспорта — лише цифри, до 7 знаків.');
  const date = parseDate(x.date);
  must(date, 'Вкажіть дату документа, напр. 17.12.2026.');
  const need = NEEDS[kind];
  const num = (v, min, max, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : def; };
  return {
    side, kind, name, passport, date,
    regNo: clean(x.regNo, 40), signer: clean(x.signer, 120), note: clean(x.note, 600),
    post: need.includes('post') ? clean(x.post, 120) : '',
    level: kind === 'reprimand' ? (REPRIMANDS[x.level] && x.level !== 'remark' ? x.level : 'written') : '',
    hours: need.includes('hours') ? num(x.hours, 1, 720, 72) : undefined,
    days: need.includes('days') ? num(x.days, 0, 3650, 0) : undefined,
    ref: need.includes('ref') ? clean(x.ref, 40).replace(/^№\s*/, '') : '',
  };
}

// Назви стовпців таблиці (перший рядок): будь-який із варіантів, без різниці у великих літерах
const COLUMNS = {
  date: ['дата', 'коли', 'date'], regNo: ['номер', 'номер документа', '№', 'no'], kind: ['подія', 'що', 'вид', 'дія', 'тип'],
  name: ['ім’я', "ім'я", 'імя', 'ім’я та прізвище', 'піб', 'особа', 'хто', 'name', 'nick', 'нік'], passport: ['паспорт', 'passport', 'static', 'статік'],
  post: ['посада', 'position'], signer: ['підписав', 'хто підписав', 'підписант'], note: ['примітка', 'підстава', 'порушення', 'нагорода', 'причина', 'коментар'],
  hours: ['годин', 'годин відсторонення'], days: ['днів', 'днів у чорному списку', 'строк, днів'], ref: ['яку догану', 'номер догани', 'догана №'],
};
const HEAD = ['Дата', 'Номер', 'Подія', 'Ім’я', 'Паспорт', 'Посада', 'Підписав', 'Примітка', 'Годин', 'Днів', 'Номер догани'];
const EXAMPLE = [
  ['01.12.2026', 'НАК-015', 'Прийняття', 'Петро Новак', '201', 'Стажер', 'Іван Головний', '', '', '', ''],
  ['05.12.2026', 'НАК-021', 'Догана', 'Петро Новак', '201', 'Стажер', 'Іван Головний', 'Запізнення на шикування', '', '', ''],
  ['09.12.2026', 'НАК-030', 'Зняття догани', 'Петро Новак', '201', '', 'Іван Головний', '', '', '', 'НАК-021'],
];

/** Рядки таблиці → записи. Повертає { rows, skipped: [{ line, why }] }. */
function fromTable(table, side) {
  must(table.length >= 2, 'У таблиці немає рядків: потрібен рядок з назвами стовпців і хоча б один запис.');
  const head = table[0].map((h) => h.toLowerCase().replace(/[’'ʼ]/g, '’').trim());
  const col = Object.fromEntries(Object.entries(COLUMNS).map(([k, names]) => [k, head.findIndex((h) => names.map((n) => n.replace(/[’'ʼ]/g, '’')).includes(h))]));
  must(col.name >= 0 && col.kind >= 0 && col.date >= 0, 'Не знайдено стовпців «Дата», «Подія» та «Ім’я». Візьміть зразок таблиці з кнопки «Зразок таблиці».');
  const rows = [];
  const skipped = [];
  for (const [i, r] of table.slice(1, MAX_ROWS + 1).entries()) {
    const get = (k) => (col[k] >= 0 ? r[col[k]] ?? '' : '');
    const what = kindOf(get('kind'));
    try {
      must(what, `невідома подія «${clean(get('kind'), 40)}»`);
      rows.push(normalizeOutside({ ...Object.fromEntries(Object.keys(COLUMNS).map((k) => [k, get(k)])), ...what }, side));
    } catch (e) {
      skipped.push({ line: i + 2, why: String(e.message ?? e).replace(/\.$/, '') });
    }
  }
  return { rows, skipped, more: Math.max(0, table.length - 1 - MAX_ROWS) };
}

/** Той самий запис уже є: дата, подія, людина й номер документа. */
const sameAs = (a, b) => a.kind === b.kind && a.date === b.date && a.name.toLowerCase() === b.name.toLowerCase() && a.regNo === b.regNo;

module.exports = { normalizeOutside, fromTable, parseDate, kindOf, sameAs, NEEDS, HEAD, EXAMPLE, LABEL };
