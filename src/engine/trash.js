// Кошик: видалене з журналу, справ, людей, штампів і чернеток лежить тут 30 днів, і його можна повернути на місце.
const { must, now, D } = require('./util');

const KEEP = 30 * D;
const MAX = 300;
const LISTS = ['docs', 'drafts', 'cases', 'pcases', 'people', 'stamps', 'outside', 'kfs'];
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** Запис кошика з файлу даних: лише відомий список і рядок із номером. */
const valid = (t) => LISTS.includes(t.list) && isObject(t.row) && typeof t.row.id === 'string' && Number.isFinite(t.at)
  && (t.list !== 'docs' || (Array.isArray(t.row.body) && Array.isArray(t.row.heading) && typeof t.row.regNo === 'string'))
  && (t.list !== 'kfs' || (Array.isArray(t.row.items) && Array.isArray(t.row.suspects) && typeof t.row.no === 'string'));

/** Чи згадує значення цей номер із довідника (поля документа, на будь-якій глибині). */
const mentions = (v, id, depth = 0) => v === id || (depth < 6 && Boolean(v) && typeof v === 'object' && Object.values(v).some((x) => mentions(x, id, depth + 1)));

const nameOf = (list, r) => ({
  docs: () => [r.regNo, r.title].filter(Boolean).join(' · '), drafts: () => r.title, cases: () => [r.no, r.title].filter(Boolean).join(' · '),
  pcases: () => [r.no, r.title].filter(Boolean).join(' · '), kfs: () => [r.no, r.title].filter(Boolean).join(' · '), outside: () => [r.regNo, r.name].filter(Boolean).join(' · '),
}[list]?.() ?? r.name) || 'Без назви';

class Trash {
  constructor(store, docs) { this.store = store; this.docs = docs; }
  get side() { return this.store.data.settings.side; }

  /** Прибрати застаріле й зайве. Повертає, скільки прибрано. */
  purge() {
    const all = this.store.list('trash');
    const keep = all.filter((t) => now() - t.at < KEEP).slice(-MAX);
    this.store.data.trash = keep;
    if (keep.length < all.length) this.store.sweep();
    return all.length - keep.length;
  }

  /** Перенести рядок списку в кошик. Повертає номер запису кошика або null, якщо рядка вже немає. */
  put(list, id) {
    const row = this.store.get(list, id);
    if (!row) return null;
    // Справи, до яких прив’язано документ: повернеться і зв’язок
    const links = list === 'docs' ? [...this.store.list('cases'), ...this.store.list('pcases')].filter((c) => (c.docs ?? []).includes(id)).map((c) => c.id) : [];
    // Документи посилаються на людину номером у довіднику. Ім’я лишається в них, інакше людина зникла б із кадрів разом із доганами
    if (list === 'people') {
      for (const d of this.store.list('docs')) if (mentions(d.fields, id)) d.names = { ...d.names, [id]: { name: row.name, passport: row.passport ?? '' } };
    }
    if (list === 'docs') this.docs.remove(id); else this.store.remove(list, id);
    const t = this.store.insert('trash', { list, row, links, side: row.side ?? null, at: now() });
    this.purge();
    this.store.save();
    return t.id;
  }

  /** Видалене в цьому органі та спільне для всіх органів (люди, справи, штампи), найновіше спершу. */
  list() {
    return this.store.list('trash').filter((t) => now() - t.at < KEEP && (!t.side || t.side === this.side)).sort((a, b) => b.at - a.at)
      .map((t) => ({ id: t.id, list: t.list, name: nameOf(t.list, t.row), at: t.at, until: t.at + KEEP }));
  }

  restore(id) {
    const t = this.store.get('trash', String(id));
    must(t && (!t.side || t.side === this.side), 'Цього запису в кошику вже немає.');
    must(!this.store.get(t.list, t.row.id), 'Цей запис уже повернено.');
    const same = t.list === 'docs' && this.docs.taken(t.row.regNo);
    this.store.data[t.list].push(t.row);
    if (t.list === 'docs') {
      for (const c of [...this.store.list('cases'), ...this.store.list('pcases')]) if (t.links?.includes(c.id) && !(c.docs ?? []).includes(t.row.id)) c.docs = [...(c.docs ?? []), t.row.id];
      this.docs.recount(t.row);
    }
    this.store.remove('trash', t.id);
    this.store.save();
    return { list: t.list, id: t.row.id, warn: same ? `Номер ${t.row.regNo} тим часом отримав інший документ. Змініть номер одного з них.` : '' };
  }

  /** Очистити видиме в цьому органі. */
  empty() {
    const ids = new Set(this.list().map((t) => t.id));
    this.store.data.trash = this.store.list('trash').filter((t) => !ids.has(t.id));
    this.store.sweep();
    this.store.save();
    return { count: ids.size };
  }
}

module.exports = { Trash, valid, KEEP };
