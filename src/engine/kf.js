// Кейс-файл (КФ): картка з підозрюваними, кваліфікацією й обставинами та матеріали — підписані документи, зображення й PDF.
// Титул з описом матеріалів — звичайний бланк; усе разом стає одним PDF (див. casefile.js).
const { must, clean, uid, now, day, LONG } = require('./util');
const { posTitle } = require('./positions');

const LABEL = 'КФ';
const MAX_ITEMS = 80;
const MAX_SUSPECTS = 20;
const AGENCY = ['НПУ', 'СБУ', 'ДБР', 'Офіс Генерального прокурора', 'УДО'];
const KINDS = ['doc', 'image', 'pdf'];
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const line = (v, max) => clean(v, max).replace(/\s+/g, ' ');

/** Кейс-файл із файлу даних: чужі й пошкоджені матеріали відкидаються. */
const reviveKf = (k) => {
  if (typeof k.no !== 'string' || typeof k.title !== 'string' || !Array.isArray(k.items)) return null;
  return {
    ...k, made: isObject(k.made) && [k.made.at, k.made.pages, k.made.bytes].every(Number.isFinite) ? { at: k.made.at, pages: k.made.pages, bytes: k.made.bytes } : null, suspects: (Array.isArray(k.suspects) ? k.suspects : []).filter((s) => isObject(s) && typeof s.name === 'string').map((s) => ({ name: s.name, passport: String(s.passport ?? '') })),
    items: k.items.filter((x) => isObject(x) && typeof x.id === 'string' && KINDS.includes(x.kind) && typeof (x.kind === 'doc' ? x.doc : x.asset) === 'string'),
  };
};

class CaseFiles {
  constructor(store, docs) { this.store = store; this.docs = docs; }
  get side() { return this.store.data.settings.side; }
  rows() { return this.store.list('kfs').filter((k) => k.side === this.side); }
  get(id) {
    const k = this.store.get('kfs', String(id));
    must(k && k.side === this.side, 'Кейс-файл не знайдено.');
    return k;
  }

  /** Справа, з якої складено кейс-файл. */
  source(k) { return k.from && ['cases', 'pcases'].includes(k.from.list) ? this.store.get(k.from.list, k.from.id) : null; }

  list() {
    return this.rows().sort((a, b) => b.updatedAt - a.updatedAt).map((k) => ({
      id: k.id, no: k.no, title: k.title, suspects: k.suspects.map((s) => s.name).join(', '), count: k.items.length, updatedAt: k.updatedAt, made: k.made ?? null, from: k.from ?? null, docs: k.items.filter((x) => x.kind === 'doc').map((x) => x.doc),
    }));
  }

  /** Матеріал для показу: назва, пояснення й чи він ще є. */
  describe(x) {
    if (x.kind !== 'doc') return { ...x, title: x.name, missing: false };
    const d = this.store.get('docs', x.doc);
    if (!d) return { ...x, title: 'Документ видалено з журналу', missing: true };
    return { ...x, title: `${d.regNo}${d.title ? ` · ${d.title}` : ''}`, at: d.publishedAt, signer: d.signerName, annulled: d.status === 'annulled', missing: false };
  }

  view(id) {
    const k = this.get(id);
    const has = new Set(k.items.map((x) => x.doc));
    const c = this.source(k);
    return {
      ...k, items: k.items.map((x) => this.describe(x)), agencies: AGENCY,
      // Документи справи, підписані після створення кейс-файлу
      fresh: (c?.docs ?? []).filter((d) => !has.has(d) && this.store.get('docs', d)), sheet: this.cover(k),
    };
  }

  taken(no, id = null) { return this.rows().some((k) => k.id !== id && k.no.toLowerCase() === no.toLowerCase()); }

  create({ from = null, docs = [] } = {}) {
    must(this.docs.ready(), 'Спершу заповніть профіль: ім’я та посаду.');
    let c = null;
    if (from) {
      must(['cases', 'pcases'].includes(from.list), 'Невідома справа.');
      c = this.store.get(from.list, String(from.id));
      must(c, 'Справу не знайдено.');
      const had = this.rows().find((k) => k.from?.list === from.list && k.from.id === c.id);
      if (had) return had;
    }
    const own = from?.list === 'pcases' && c.no && !this.taken(c.no) ? c.no : '';
    // Номер справи прокуратури — це вже номер кейс-файлу; власна нумерація від нього не змінюється
    let no = own;
    while (!no) { const next = this.docs.takeNo(LABEL, ''); if (!this.taken(next)) no = next; }
    const names = clean(c?.defendant?.name, 400).split(',').map((x) => x.trim()).filter(Boolean);
    const k = this.store.insert('kfs', {
      side: this.side, no, title: c?.title ?? '', agency: AGENCY.includes(c?.from) ? c.from : '', to: '', articles: '', openedAt: c?.receivedAt ?? now(),
      suspects: names.slice(0, MAX_SUSPECTS).map((name) => ({ name, passport: names.length === 1 ? c.defendant.passport ?? '' : '' })),
      story: c?.materials ?? c?.notes ?? '', proof: '', items: [], from: c ? { list: from.list, id: c.id } : null, updatedAt: now(),
    });
    this.addDocs(k.id, [...(c?.docs ?? []), ...docs]);
    this.store.save();
    return k;
  }

  save(id, x) {
    const k = this.get(id);
    // Невдалий номер не заважає зберегти решту картки: лишається попередній, а людина бачить чому
    const want = line(x.no, 40).replace(/^№\s*/, '');
    const warn = !want ? `Номер не може бути порожнім: лишається ${k.no}.` : this.taken(want, k.id) ? `Кейс-файл ${want} уже є: лишається ${k.no}.` : '';
    const no = warn ? k.no : want;
    Object.assign(k, {
      no, title: line(x.title, 200), agency: line(x.agency, 120), to: line(x.to, 120), articles: clean(x.articles, 2000), openedAt: Number(x.openedAt) || k.openedAt,
      suspects: (Array.isArray(x.suspects) ? x.suspects : []).slice(0, MAX_SUSPECTS).map((s) => ({ name: line(s?.name, 80), passport: line(s?.passport, 20) })).filter((s) => s.name || s.passport),
      story: clean(x.story, LONG), proof: clean(x.proof, LONG), updatedAt: now(),
    });
    this.store.save();
    return { id: k.id, warn };
  }

  room(k, n = 1) { must(k.items.length + n <= MAX_ITEMS, `У кейс-файлі може бути до ${MAX_ITEMS} матеріалів.`); }

  /** Додати документи журналу; ті, що вже є, не повторюються. */
  addDocs(id, ids) {
    const k = this.get(id);
    const has = new Set(k.items.map((x) => x.doc));
    const add = [...new Set(ids.map(String))].filter((d) => !has.has(d) && this.store.get('docs', d)).map((d) => this.store.get('docs', d)).sort((a, b) => a.publishedAt - b.publishedAt);
    this.room(k, add.length);
    k.items.push(...add.map((d) => ({ id: uid(), kind: 'doc', doc: d.id })));
    k.updatedAt = now();
    this.store.save();
    return { added: add.length };
  }

  addFile(id, { kind, name, asset, pages }) {
    const k = this.get(id);
    this.room(k);
    k.items.push({ id: uid(), kind, asset, name: line(name, 200) || (kind === 'pdf' ? 'Документ PDF' : 'Зображення'), ...(pages ? { pages } : {}) });
    k.updatedAt = now();
    this.store.save();
  }

  /** Порядок, підписи й склад: items — [{ id, name }]; кого немає в переліку, той прибраний. */
  arrange(id, items) {
    const k = this.get(id);
    const byId = new Map(k.items.map((x) => [x.id, x]));
    const seen = new Set();
    k.items = (Array.isArray(items) ? items : []).filter((x) => byId.has(x?.id) && !seen.has(x.id) && seen.add(x.id)).map((x) => {
      const old = byId.get(x.id);
      return old.kind === 'doc' ? old : { ...old, name: line(x.name, 200) || old.name };
    });
    k.updatedAt = now();
    this.store.save();
  }

  /** Титул з описом. pages — [{ from, to }] для кожного матеріалу, total — усього аркушів; без них — попередній вигляд. */
  cover(k, { pages = null, total = 0 } = {}) {
    const me = this.docs.me();
    const paras = (s) => String(s ?? '').split(/\r?\n+/).map((x) => x.trim()).filter(Boolean);
    const who = k.suspects.map((s) => `**${s.name || '……'}**${s.passport ? ` (паспорт № ${s.passport})` : ''}`).join('; ');
    const items = k.items.map((x, i) => {
      const m = this.describe(x);
      const about = x.kind === 'doc' ? (m.missing ? '' : ` від ${day(m.at)}, підписав ${m.signer}${m.annulled ? ' (анульовано)' : ''}`) : x.kind === 'pdf' ? ' (PDF)' : ' (зображення)';
      const at = pages?.[i];
      return `${i + 1}. ${m.title}${about}${at ? ` — арк. ${at.from === at.to ? at.from : `${at.from}–${at.to}`}` : ''}.`;
    });
    const story = paras(k.story);
    const proof = paras(k.proof);
    return {
      type: 'kf', group: 'kf', regNo: k.no, heading: ['КЕЙС-ФАЙЛ'], title: k.title, organ: this.docs.organ(me.position, 'kf'), seal: this.docs.seal(me.position, 'kf'), formal: false,
      classification: 'ДЛЯ СЛУЖБОВОГО КОРИСТУВАННЯ', status: pages ? 'published' : 'preview', date: now(), publishedAt: pages ? now() : null, phrase: '',
      body: [
        ...(k.agency ? [`Орган досудового розслідування: **${k.agency}**.`] : []),
        `Дата початку: ${day(k.openedAt)}.`,
        ...(k.to ? [`Передається до: ${k.to}.`] : []),
        ...(who ? [`${k.suspects.length > 1 ? 'Підозрювані' : 'Підозрюваний(-а)'}: ${who}.`] : []),
        ...(k.articles ? [`Правова кваліфікація: ${paras(k.articles).join('; ')}`] : []),
        ...(story.length ? ['ОБСТАВИНИ:', ...story] : []),
        ...(proof.length ? ['ДОКАЗИ:', ...proof] : []),
        'ОПИС МАТЕРІАЛІВ:', ...(items.length ? items : ['Матеріалів ще немає.']),
        ...(pages ? [`Усього матеріалів: ${k.items.length}, аркушів разом із титулом: ${total}.`] : []),
      ],
      signerName: me.name, signerTitle: posTitle(me.position, me), signatureImage: this.store.image(me.signature), sealImage: this.store.image(me.seal), stamps: [], layout: null,
    };
  }

  /** Чого бракує, щоб скласти файл. */
  check(k) {
    must(k.title, 'Впишіть назву або суть справи.');
    must(k.items.length, 'Додайте хоча б один матеріал: документ, зображення або PDF.');
    const lost = k.items.findIndex((x) => this.describe(x).missing);
    must(lost < 0, `Матеріал ${lost + 1}: документ видалено з журналу. Поверніть його з кошика або приберіть цей рядок.`);
  }
}

module.exports = { CaseFiles, reviveKf, LABEL, MAX_ITEMS };
