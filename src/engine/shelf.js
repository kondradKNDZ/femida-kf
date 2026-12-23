// Полиця бібліотеки: хто видає кожен вид документа. Потрібна для фільтрів і перегляду зразків інших посад.
const { Store } = require('./store');
const { Court } = require('./court');
const { Docs, GAP } = require('./docs');
const { BY_KEY } = require('./doctypes');
const { SIDES, MINISTRIES, posTitle } = require('./positions');

const FORMS = {
  УКЗ: 'Указ', РОЗ: 'Розпорядження', НАК: 'Наказ', ЗАКОН: 'Закон', ПКМ: 'Постанова Кабінету Міністрів', РКДО: 'Рішення керівників організацій',
  ПОСТ: 'Постанова прокурора', ОБВ: 'Обвинувальний акт', ПРП: 'Припис', ЗАП: 'Офіційний запит', УХВ: 'Ухвала', ВИР: 'Вирок', СУД: 'Рішення або постанова суду', ОРД: 'Ордер',
  СЛ: 'Рапорт або службова записка', ДО: 'Доручення',
};

/** Те саме, що бачить людина на цій посаді; замість імені — пропуск. */
function docsAs({ side, position, ministry }) {
  const store = new Store();
  store.data.settings.side = side;
  Object.assign(store.data.settings.profiles[side], { name: GAP, position, ministry });
  return new Docs(store, new Court(store));
}

let shelf = null;
/** Вид документа → посади, які його видають; kinds — форми чистого бланка, дозволені посаді. */
function all() {
  if (!shelf) {
    shelf = new Map();
    for (const [side, { positions }] of Object.entries(SIDES)) {
      for (const position of positions) {
        for (const ministry of position === 'dep_min' ? Object.keys(MINISTRIES) : [null]) {
          const post = { side, position, ministry };
          for (const t of docsAs(post).catalogue()) {
            if (!shelf.has(t.key)) shelf.set(t.key, []);
            shelf.get(t.key).push({ ...post, kinds: t.key === 'free' ? t.fields.find((f) => f.k === 'kind').options.map((o) => o.v) : null });
          }
        }
      }
    }
  }
  return shelf;
}
const posts = (type) => all().get(type) ?? [];
const same = (p, me) => p.side === me.side && p.position === me.position && (p.ministry ?? null) === (me.ministry ?? null);
/** who: '' — усі, 'mine' — посада me, інакше ключ органу. */
const fits = (who, me) => (p) => !who || (who === 'mine' ? same(p, me) : p.side === who);

/** Що видає орган чи посада: вид і його форми. Для фільтрів, коли зразки приходять сторінками. */
function offer(who, me) {
  const out = [];
  for (const [type, list] of all()) {
    const fit = list.filter(fits(who, me));
    if (!fit.length) continue;
    const labels = fit.some((p) => !p.kinds) ? [BY_KEY[type].index] : [...new Set(fit.flatMap((p) => p.kinds))];
    out.push({ type, typeName: BY_KEY[type].title, forms: labels.map((label) => ({ label, form: FORMS[label] ?? label })) });
  }
  return out;
}

/** Підпис зразка для списку; null — застосунок такого виду не знає. me: { side, position, ministry } */
function describe(row, me) {
  const fit = posts(row.type).filter((p) => !p.kinds || !FORMS[row.label] || p.kinds.includes(row.label));
  if (!fit.length) return null;
  const label = FORMS[row.label] ? row.label : BY_KEY[row.type].index;
  return {
    ...row, label, form: FORMS[label] ?? label, typeName: BY_KEY[row.type].title, sides: [...new Set(fit.map((p) => p.side))], post: fit[0],
    who: [...new Set(fit.map((p) => posTitle(p.position)))], mine: fit.some((p) => same(p, me)),
  };
}

module.exports = { describe, docsAs, offer, FORMS };
