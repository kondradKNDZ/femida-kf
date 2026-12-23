// Документообіг без сервера: форма → бланк → підписання з номером → журнал → анулювання.
// Складання бланка повторює Державний портал: орган, печатка, гриф, номер «ІНДЕКС-NNN», код перевірки.
const crypto = require('crypto');
const { TYPES, BY_KEY, GROUPS, courtName } = require('./doctypes');
const { normalize, publicFields } = require('./fields');
const { POS, MINISTRIES, SIDES, SIGNATURE_ORG, effective, posTitle } = require('./positions');
const { UserError, now, must, clean, H, LONG } = require('./util');
const { PHRASE } = require('./store');
const rules = require('./rules');
const { cleanLayout, templateOf } = require('./layout');

const GAP = '……';
const GAP_ID = '__gap';
const ME = Object.fromEntries(Object.keys(SIDES).map((k) => [k, `me:${k}`]));
const SEALS = {
  pm: "ПРЕМ'ЄР-МІНІСТР", vpm: "ВІЦЕ-ПРЕМ'ЄР-МІНІСТР", min_mvs: 'МІНІСТР ВНУТРІШНІХ СПРАВ', min_mo: 'МІНІСТР ОБОРОНИ', min_mju: 'МІНІСТР ЮСТИЦІЇ', min_mf: 'МІНІСТР ФІНАНСІВ',
  min_moz: "МІНІСТР ОХОРОНИ ЗДОРОВ'Я", min_mip: 'МІНІСТР ІНФОРМПОЛІТИКИ', dep_min: 'ЗАСТУПНИК МІНІСТРА', npu_head: 'НАЦІОНАЛЬНА ПОЛІЦІЯ', judge_appeal: 'АПЕЛЯЦІЙНИЙ СУД',
};
const DEPT_SEALS = { court: 'СУД ПЕРШОЇ ІНСТАНЦІЇ', ogp: 'ГЕНЕРАЛЬНА ПРОКУРАТУРА', udo: 'УПРАВЛІННЯ ДЕРЖОХОРОНИ', ka: 'КОЛЕГІЯ АДВОКАТІВ' };
const GAPS = 'У тексті лишилися пропуски «……». Впишіть замість них свої дані.';
const TOP_PROS = ['gp', 'gp_dep'];

const isPublic = (def, fields = {}) => !def.restricted || Boolean(def.publicIf?.(fields));
const limit = (v, lo, hi, def) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
/** Місце штампа: аркуш і відсотки його ширини та висоти. */
const stampPlace = (s) => ({ page: Math.round(limit(s?.page, 0, 99, 0)), x: limit(s?.x, -95, 100, 60), y: limit(s?.y, -95, 100, 70), w: limit(s?.w, 2, 95, 20) });
const cleanNo = (v) => clean(v, 40).replace(/^№\s*/, '');
/** Відсортовані номери → проміжки [від, до]. */
const runs = (nums) => nums.reduce((out, n) => { const last = out.at(-1); if (last && n === last[1] + 1) last[1] = n; else out.push([n, n]); return out; }, []);
/** «6, 9, 12–20 і ще 4»: сусідні номери — проміжком, довгий список — коротко. */
function spans(list, max = 6) {
  const text = list.map(([a, b]) => (a === b ? `${a}` : b === a + 1 ? `${a}, ${b}` : `${a}–${b}`));
  return text.length > max ? `${text.slice(0, max - 1).join(', ')} і ще ${text.length - max + 1}` : text.join(', ');
}
const URL_RE = /(?:https?:\/\/|www\.|discord\.gg\/)[^\s<>()"«»]+/gi;

/** Посилань у текстах документів немає: прибираються разом із порожніми дужками та підписами до них. */
function noLinks(text) {
  const s = String(text ?? '');
  if (!/https?:\/\/|www\.|discord\.gg\//i.test(s)) return s;
  const out = s.replace(URL_RE, '')
    .replace(/\(\s*[^()]{0,40}?:\s*\)/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/(\s*[,;])+\s*$/g, '')
    .replace(/\s+([.,;:])/g, '$1')
    .replace(/:\s*([.,;])/g, '$1')
    .replace(/[ \t]+$/gm, '')
    .trim();
  return /^[^.!?]{0,40}:$/.test(out) ? '' : out;
}

/** Зауваження за законом (строк, повноваження, повтор номера): автор може свідомо його пропустити. */
class LawError extends UserError {}

class Docs {
  constructor(store, court) { this.store = store; this.court = court; this.hay = new WeakMap(); }
  get settings() { return this.store.data.settings; }
  get side() { return this.settings.side; }

  // ---------- хто підписує ----------
  me(side = this.side) {
    const p = this.settings.profiles[side];
    return p ? { id: ME[side], ...p } : null;
  }

  ready() {
    const p = this.me();
    return Boolean(p?.name && POS[p.position] && (p.position !== 'dep_min' || MINISTRIES[p.ministry]));
  }

  /** Від імені якої посади підписується документ; null — видати не можна. Віцепрем’єр і заступник міністра діють і за керівника. */
  signerPos(def, me = this.me()) {
    if (!me || typeof def.issuers === 'string' || def.issuers.includes(me.position)) return me?.position ?? null;
    if (me.position === 'dep_min' && def.deputies && !def.deputies.includes(me.ministry)) return null;
    const eff = effective(me);
    return def.issuers.find((k) => eff.has(k)) ?? null;
  }

  canIssue(def) { return !def.hidden && Boolean(this.signerPos(def)); }

  catalogue() {
    const eff = effective(this.me());
    const order = Object.keys(GROUPS);
    // allow — які значення доступні посаді
    const tune = (f) => {
      if (f.type === 'list') return { ...f, fields: f.fields.map(tune) };
      if (!f.allow) return f;
      const ok = f.allow(eff);
      const options = f.options.filter((o) => ok.includes(o.v));
      return { ...f, options, ...(f.type === 'sel' && (options.length === 1 || f.k === 'kind') ? { value: options[0]?.v } : {}) };
    };
    return TYPES.filter((t) => this.canIssue(t)).sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group)).map((t) => ({
      key: t.key, index: t.catIndex ?? this.label(t, {}), group: t.group, groupName: GROUPS[t.group], title: t.title, law: t.law, approval: this.needsApproval(t), fields: publicFields(t.fields.map(tune)),
    }));
  }

  def(type) {
    const def = Object.hasOwn(BY_KEY, type) ? BY_KEY[type] : null;
    const off = rules.current()?.types;
    must(!def || type === 'act' || !def.hidden || !(off && Object.hasOwn(off, type) && off[type].disabled), 'Цей вид документа вимкнено пакетом правил: його більше не видають.');
    must(def && this.canIssue(def), 'Цей документ ваша посада не видає.');
    return def;
  }

  // ---------- бланк ----------
  organ(position, type) {
    if (type === 'pkm' || type === 'law') return 'КАБІНЕТ МІНІСТРІВ ШТАТУ NG';
    if (position === 'pm' || position === 'vpm') return "АПАРАТ ПРЕМ'ЄР-МІНІСТРА ШТАТУ NG";
    if (position === 'kau') return 'АПАРАТ УРЯДУ ШТАТУ NG';
    const { dept, ministry } = POS[position];
    if (ministry) return `${MINISTRIES[ministry].name} штату NG`.toUpperCase();
    if (position === 'judge' || position === 'judge_appeal') return courtName(position).toUpperCase();
    return SIGNATURE_ORG[dept];
  }

  seal(position, type) {
    const { dept } = POS[position];
    return { top: type === 'pkm' ? 'КАБІНЕТ МІНІСТРІВ' : SEALS[position] ?? DEPT_SEALS[dept] ?? 'АПАРАТ УРЯДУ', bottom: 'ШТАТУ NG', ink: dept === 'ogp' ? '#1f2328' : '#1c3a5e' };
  }

  // Указ, постанова, закон, розпорядження глави Уряду — на бланку в рамці
  formal(index, position) { return ['УКЗ', 'ПКМ', 'ЗАКОН'].includes(index) || (index === 'РОЗ' && ['pm', 'vpm'].includes(position)); }

  // Довідники для текстів: люди (разом із власником), справи; GAP_ID — «……» у попередньому перегляді
  lookup() {
    return {
      get: (name, id) => {
        if (id === GAP_ID) return this.placeholder(name);
        if (name === 'people') for (const side of Object.keys(ME)) if (id === ME[side]) return this.me(side);
        return this.store.get(name, id);
      },
    };
  }

  placeholder(name) {
    if (name === 'people') return { id: GAP_ID, name: GAP, passport: GAP, position: 'other', title: GAP };
    const me = this.me();
    return {
      id: GAP_ID, no: GAP, title: GAP, kind: 'civil', court: me.position === 'judge_appeal' ? 'appeal' : 'first', status: 'registered',
      plaintiff: { name: GAP }, defendant: { name: GAP }, judgeId: me.id,
    };
  }

  helpers(def, sp = null) {
    const me = this.me();
    const db = this.lookup();
    return {
      app: { court: this.court }, db, def, actor: me, eff: effective(me), signerPos: sp ?? this.signerPos(def) ?? me.position, signerName: me.name, signerTitle: posTitle(me.position, me),
      p: (id) => { const x = db.get('people', id); must(x, 'Особу не знайдено в довіднику.'); return x; },
      has: (keys) => keys.includes(me.position),
      optLabel: (k, v) => def.fields.find((f) => f.k === k)?.options?.find((o) => o.v === v)?.l ?? v,
    };
  }

  build(def, fields, sp = null) {
    const a = this.helpers(def, sp);
    const phrase = clean(this.settings.phrase, 120);
    const text = (s) => noLinks(rules.phrases(s)).replaceAll(` ${PHRASE}`, phrase ? ` ${phrase}` : '');
    return {
      title: clean(text(def.titleOf(fields, a)), LONG),
      body: def.body(fields, a).filter((x) => x !== null && x !== undefined).map(text).filter((x) => x.trim() !== ''),
      heading: def.heading(fields, a).filter(Boolean),
      organ: this.organ(a.signerPos, def.key), seal: this.seal(a.signerPos, def.key), formal: this.formal(def.indexOf?.(fields, a) ?? def.index, a.signerPos),
      classification: isPublic(def, fields) ? 'ОФІЦІЙНИЙ' : 'ДЛЯ СЛУЖБОВОГО КОРИСТУВАННЯ',
      signerName: a.signerName, signerTitle: a.signerTitle, signerPos: a.signerPos,
    };
  }

  // Ручна правка готового тексту: абзаци розділені порожнім рядком
  override(built, o) {
    if (!o?.on) return built;
    const body = String(o.body ?? '').split(/\r?\n\s*\r?\n/).map((x) => noLinks(clean(x, LONG))).filter(Boolean);
    return { ...built, title: clean(noLinks(o.title), LONG), heading: [clean(o.head1, 80), clean(o.head2, 120)].filter(Boolean), body, signerTitle: clean(o.signerTitle, 120) || built.signerTitle };
  }

  // ---------- номери ----------
  label(def, fields) {
    const index = def.indexOf?.(fields, this.helpers(def)) ?? def.index;
    const sub = def.sub?.(fields);
    return sub ? `${index}-${sub}` : index;
  }

  counterKey(label) { return `${this.side}:${label}`; }
  // Вигляд номера: що перед лічильником, що після і скільки в ньому цифр
  rule(label) { return this.store.data.numbering[this.counterKey(label)] ?? (label === 'ЗАКОН' ? { pre: '', post: '', width: 1 } : { pre: `${label}-`, post: '', width: 3 }); }
  nextCount(label) { return String((this.store.data.counters[this.counterKey(label)] ?? 0) + 1).padStart(this.rule(label).width, '0'); }
  nextNo(label) { const r = this.rule(label); return `${r.pre}${this.nextCount(label)}${r.post}`; }
  /** Лічильник із номера або null, якщо номер іншого вигляду. */
  countOf(label, no) {
    const r = this.rule(label);
    const tail = no.length > r.pre.length + r.post.length && no.startsWith(r.pre) && no.endsWith(r.post) ? no.slice(r.pre.length, no.length - r.post.length) : '';
    return /^\d{1,9}$/.test(tail) ? Number(tail) : null;
  }
  taken(no) { return this.store.list('docs').some((d) => d.side === this.side && d.regNo === no); }

  // Спільного реєстру немає, тож номер можна вписати свій; наступний рахується від нього
  takeNo(label, wanted) {
    const no = cleanNo(wanted) || this.nextNo(label);
    const n = this.countOf(label, no);
    if (n !== null) this.store.data.counters[this.counterKey(label)] = n;
    return no;
  }

  /** Усі лічильники, які потрібні посаді або вже використані. */
  numbering() {
    const prefix = this.counterKey('');
    const found = new Map([[this.annulAct(), new Set(['Акт про анулювання'])]]);
    const add = (label, name) => { if (!found.has(label)) found.set(label, new Set()); if (name) found.get(label).add(name); };
    for (const t of this.catalogue()) {
      const def = BY_KEY[t.key];
      const kind = t.fields.find((f) => f.k === 'kind');
      for (const v of kind?.options?.length ? kind.options.map((o) => o.v) : ['']) add(this.label(def, { kind: v }), t.title);
    }
    for (const k of Object.keys({ ...this.store.data.counters, ...this.store.data.numbering })) if (k.startsWith(prefix)) add(k.slice(prefix.length));
    return [...found].map(([label, names]) => ({ label, name: [...names].join(', '), pre: this.rule(label).pre, next: this.nextCount(label), post: this.rule(label).post }))
      .sort((a, b) => a.label.localeCompare(b.label, 'uk'));
  }

  saveNumbering(rows) {
    const ready = (Array.isArray(rows) ? rows : []).map((r) => {
      const next = clean(r?.next, 9);
      must(/^\d{1,9}$/.test(next) && Number(next) > 0, `${clean(r?.label, 40)}: наступний номер — цифрами, від 1.`);
      return { key: this.counterKey(clean(r.label, 40)), count: Number(next) - 1, rule: { pre: clean(r.pre, 20), post: clean(r.post, 15), width: next.length } };
    });
    for (const r of ready) {
      const was = this.store.data.numbering[r.key];
      const moved = r.count !== (this.store.data.counters[r.key] ?? 0);
      this.store.data.counters[r.key] = r.count;
      this.store.data.numbering[r.key] = r.rule;
      // Нумерацію почали спочатку (наприклад, новий рік): «Наступний» змінили й він не більший за наявний номер.
      // Тоді перевірка дивиться лише на документи після цієї зміни, інакше старі номери вічно були б «повторами»
      const label = r.key.slice(this.counterKey('').length);
      const top = Math.max(0, ...this.store.list('docs').filter((d) => d.side === this.side && d.label === label && d.regNo).map((d) => this.countOf(label, d.regNo) ?? 0));
      const since = moved && r.count < top ? now() : Number(was?.since) || 0;
      if (since) r.rule.since = since;
    }
    this.store.save();
  }

  /**
   * Перевірка журналу за кожною серією номерів: пропуски, повтори й номери, не менші за «Наступний». Номери іншого вигляду
   * не рахуються, як і документи до того, як нумерацію почали спочатку (див. saveNumbering).
   */
  numberingIssues() {
    const series = new Map();
    for (const d of this.store.list('docs')) {
      if (d.side !== this.side || !d.label || !d.regNo) continue;
      // Документи до того, як нумерацію почали спочатку, не рахуються
      if (d.publishedAt < (Number(this.rule(d.label).since) || 0)) continue;
      const n = this.countOf(d.label, d.regNo);
      if (n === null) continue;
      if (!series.has(d.label)) series.set(d.label, []);
      series.get(d.label).push(n);
    }
    const out = [];
    for (const [label, all] of series) {
      const nums = all.sort((a, b) => a - b);
      const have = [...new Set(nums)];
      const dups = [...new Set(nums.filter((n, i) => n === nums[i - 1]))];
      // Пропуски — між найменшим і найбільшим номером: свій початок нумерації пропуском не є
      const holes = have.slice(1).map((n, i) => [have[i] + 1, n - 1]).filter(([a, b]) => a <= b);
      const gaps = holes.reduce((sum, [a, b]) => sum + b - a + 1, 0);
      const next = (this.store.data.counters[this.counterKey(label)] ?? 0) + 1;
      const above = have.filter((n) => n >= next);
      if (!gaps && !dups.length && !above.length) continue;
      const many = (k) => (k > 1 ? 'номери' : 'номер');
      const parts = [];
      if (gaps) parts.push(`пропущено ${many(gaps)} ${spans(holes)}`);
      if (dups.length) parts.push(`${many(dups.length)} ${spans(runs(dups))} ${dups.length > 1 ? 'повторюються' : 'повторюється'}`);
      if (above.length) parts.push(`${many(above.length)} ${spans(runs(above))} уже є, а наступним стоїть ${next}`);
      out.push({ label, gaps: holes, dups, above, next, text: `${label}: ${parts.join('; ')}` });
    }
    return out.sort((a, b) => a.label.localeCompare(b.label, 'uk'));
  }

  /** Інший номер уже підписаного документа. Разом із ним змінюються згадки в акті про анулювання. */
  renumber(id, wanted, force = false) {
    const doc = this.get(id);
    const no = cleanNo(wanted);
    must(no, 'Впишіть номер.');
    const old = doc.regNo;
    if (no === old) return;
    if (!force && this.taken(no)) throw new LawError(`Номер ${no} у журналі вже є.`);
    doc.regNo = no;
    const { label } = doc;
    const key = label && this.counterKey(label);
    const n = label && this.countOf(label, no);
    if (n && n > (this.store.data.counters[key] ?? 0)) this.store.data.counters[key] = n;
    const act = doc.annul && this.store.get('docs', doc.annul.docId);
    if (act) {
      const swap = (s) => String(s).split(`документ ${old} `).join(`документ ${no} `);
      act.body = act.body.map(swap);
      if (act.title === `Про анулювання документа ${old}`) act.title = `Про анулювання документа ${no}`;
    }
    for (const d of this.store.list('docs')) if (d.annul?.docId === id) d.annul.docNo = no;
    this.store.save();
  }

  // ---------- перевірки за законом ----------
  // Обвинувальний акт прокурора затверджує Генеральний прокурор або заступник (ст. 7.1 ЗП)
  needsApproval(def) { return def.key === 'obv' && !TOP_PROS.includes(this.me()?.position); }

  /** Зауваження до заповненого документа або null. */
  lawIssue(def, fields, options) {
    const a = this.helpers(def);
    try {
      def.validate?.(fields, a);
      if (def.key === 'post' && fields.kind === 'suspend') must(a.p(fields.person).passport, `У ${a.p(fields.person).name} не вказано номер паспорта — допишіть його в довіднику «Люди».`);
    } catch (e) {
      if (e instanceof UserError) return e.message;
      throw e;
    }
    if (this.needsApproval(def) && !clean(options.approver, 80)) return 'Обвинувальний акт затверджує Генеральний прокурор або заступник (ст. 7.1 ЗП) — вкажіть, хто затвердив.';
    const no = cleanNo(options.regNo) || this.nextNo(this.label(def, fields));
    return this.taken(no) ? `Номер ${no} у журналі вже є.` : null;
  }

  // Зразок із бібліотеки має місця, які треба заповнити своїм
  gaps(built) { return [built.title, ...built.heading, ...built.body].some((x) => x.includes(GAP)) ? GAPS : null; }

  // ---------- попередній перегляд ----------
  preview({ type, input = {}, options = {} }) {
    must(this.ready(), 'Спершу заповніть профіль: ім’я та посаду.');
    const def = this.def(type);
    const db = this.lookup();
    let missing = null;
    let fields;
    try {
      fields = normalize(def.fields, input, { db });
    } catch (e) {
      if (!(e instanceof UserError)) throw e;
      missing = e.message;
      fields = this.lenient(def, input, db);
      this.fillGaps(def, fields);
    }
    const auto = this.build(def, fields);
    const law = missing ? null : this.lawIssue(def, fields, options) ?? this.gaps(this.override(auto, options.override));
    if (missing) auto.body = auto.body.map((x) => x.replace(/\b(undefined|null)\b/g, GAP));
    const nextNo = this.nextNo(this.label(def, fields));
    return {
      missing, law, nextNo, label: def.indexOf?.(fields, this.helpers(def)) ?? def.index,
      auto: { title: auto.title, head1: auto.heading[0] ?? '', head2: auto.heading[1] ?? '', signerTitle: auto.signerTitle, body: auto.body.join('\n\n') },
      doc: {
        ...this.override(auto, options.override), type, group: def.groupOf?.(fields) ?? def.group, status: 'preview', regNo: cleanNo(options.regNo) || nextNo, date: now(),
        signatureImage: this.store.image(this.me().signature), sealImage: this.store.image(this.sealId(options)), phrase: this.settings.phrase,
        stamps: this.stampRows(options).map((s) => ({ ...s, image: this.store.image(s.asset) })), layout: cleanLayout(options.layout, noLinks),
      },
    };
  }

  // Значення, яке ще не дописали (зникла справа, невірне число), не зупиняє перегляд
  lenient(def, input, db) {
    const safe = { ...input };
    for (let i = 0; i <= def.fields.length; i += 1) {
      try {
        return normalize(def.fields, safe, { db, lenient: true });
      } catch (e) {
        const bad = def.fields.find((f) => f.label && safe[f.k] !== undefined && e.message.includes(`«${f.label}»`));
        if (!bad) break;
        delete safe[bad.k];
      }
    }
    return normalize(def.fields, {}, { db, lenient: true });
  }

  // Незаповнене обов’язкове — пропуском «……», щоб було видно, що ще треба вписати
  fillGaps(def, fields) {
    for (const f of def.fields) {
      if (!(f.k in fields)) continue;
      const v = fields[f.k];
      if (f.type === 'num' && v === null) fields[f.k] = f.value ?? 0;
      if (!f.req || f.optionalIf?.(fields)) continue;
      if (['text', 'area'].includes(f.type) && !v) fields[f.k] = GAP;
      if (['person', 'case'].includes(f.type) && !v) fields[f.k] = GAP_ID;
      if (f.type === 'citizen') fields[f.k] = { name: v?.name || GAP, passport: v?.passport || GAP };
      if (f.type === 'datetime' && !v) fields[f.k] = now();
      if (f.type === 'list') fields[f.k] = v?.length ? v.map((r) => Object.fromEntries(Object.entries(r).map(([k, x]) => [k, x || (f.fields.find((y) => y.k === k)?.req ? GAP : x)]))) : [Object.fromEntries(f.fields.map((x) => [x.k, GAP]))];
      if (f.type === 'checks' && !v?.length) fields[f.k] = [GAP];
    }
  }

  // ---------- печатка й штампи ----------
  sealId(options) { return (options.seal && this.store.get('stamps', options.seal)?.asset) || this.me().seal; }
  stampRows(options) {
    return (Array.isArray(options.stamps) ? options.stamps : []).slice(0, 12).map((s) => ({ asset: this.store.get('stamps', s?.id)?.asset ?? null, ...stampPlace(s) })).filter((s) => s.asset);
  }

  // ---------- розташування на аркуші ----------
  /** Підписаний документ: нове розташування елементів і штампів (порядок — як у view). */
  saveLayout(id, layout, stamps) {
    const doc = this.get(id);
    doc.layout = cleanLayout(layout, noLinks);
    (doc.stampRows ?? []).filter((s) => this.store.image(s.asset)).forEach((s, i) => { if (stamps?.[i]) Object.assign(s, stampPlace(stamps[i])); });
    this.store.save();
  }
  /** Зразок розташування для нових документів цього виду. */
  saveTemplate(type, layout) {
    const key = `${this.side}:${this.def(type).key}`;
    const t = templateOf(layout);
    if (t) this.store.data.layouts[key] = t; else delete this.store.data.layouts[key];
    this.store.save();
    return Boolean(t);
  }
  templates() { return Object.fromEntries(Object.entries(this.store.data.layouts).filter(([k]) => k.startsWith(`${this.side}:`)).map(([k, v]) => [k.split(':')[1], v])); }

  // ---------- підписання ----------
  /** force — автор побачив зауваження за законом і все одно підписує. */
  sign({ type, input = {}, options = {}, draftId = null, force = false }) {
    must(this.ready(), 'Спершу заповніть профіль: ім’я та посаду.');
    const def = this.def(type);
    const fields = normalize(def.fields, input, { db: this.lookup() });
    const built = this.override(this.build(def, fields), options.override);
    const issue = force ? null : this.lawIssue(def, fields, options) ?? this.gaps(built);
    if (issue) throw new LawError(issue);
    must(built.body.length, 'Текст документа порожній.');
    const doc = this.publish(def, fields, built, options);
    const approver = this.needsApproval(def) ? clean(options.approver, 80) : '';
    if (approver) doc.approval = { approverName: approver };
    this.court.onSigned(def, doc, this.me(), options);
    if (draftId) this.store.remove('drafts', draftId);
    this.store.save();
    return doc;
  }

  publish(def, fields, built, options = {}) {
    const me = this.me();
    const t = now();
    const doc = this.store.insert('docs', {
      side: this.side, type: def.key, group: def.groupOf?.(fields) ?? def.group, regNo: this.takeNo(this.label(def, fields), options.regNo), ...built,
      // Хто був «я» в момент підписання: після зміни персонажа кадри показують саме його
      signerId: me.id, meAs: { name: me.name, passport: me.passport ?? '' }, label: this.label(def, fields), status: 'published', publishedAt: t, public: isPublic(def, fields), fields, manual: options.override?.on === true,
      // Підпис, печатка й штампи — такі, якими вони були в момент підписання
      signature: me.signature, sealAsset: this.sealId(options), stampRows: this.stampRows(options), layout: cleanLayout(options.layout, noLinks), phrase: this.settings.phrase,
    });
    if (this.settings.verify) doc.verify = this.code(doc.id);
    if (def.tracker) doc.due = t + def.tracker(fields);
    return doc;
  }

  code(id) {
    const h = crypto.createHmac('sha256', this.store.data.secret).update(`doc:${id}`).digest('hex').toUpperCase();
    return `${h.slice(0, 4)}-${h.slice(4, 8)}`;
  }

  // ---------- журнал ----------
  get(id) {
    const doc = this.store.get('docs', id);
    must(doc, 'Документ не знайдено.');
    return doc;
  }

  view(id) {
    const d = this.get(id);
    const def = BY_KEY[d.type];
    const own = d.side === this.side && this.ready();
    return {
      ...d, typeName: def?.title ?? '', signatureImage: this.store.image(d.signature), sealImage: this.store.image(d.sealAsset),
      stamps: (d.stampRows ?? []).map((s) => ({ ...s, image: this.store.image(s.asset) })).filter((s) => s.image),
      can: { annul: own && d.status === 'published' && d.type !== 'act', copy: own && Boolean(def) && this.canIssue(def) },
    };
  }

  list() {
    return this.store.list('docs').filter((d) => d.side === this.side).sort((a, b) => b.publishedAt - a.publishedAt).map((d) => ({
      id: d.id, type: d.type, typeName: BY_KEY[d.type]?.title ?? '', group: d.group, regNo: d.regNo, title: d.title, status: d.status,
      publishedAt: d.publishedAt, signerName: d.signerName, verify: d.verify ?? '', due: d.due ?? null, done: Boolean(d.done),
    }));
  }

  /** Текст документа для пошуку малими літерами, без розмітки «**». Запам’ятовується, доки документ не змінився. */
  haystack(d) {
    const key = [d.regNo, d.title, d.verify, d.signerName, d.heading, d.body];
    const had = this.hay.get(d);
    if (had && had.key.every((x, i) => x === key[i])) return had.text;
    const text = [d.regNo, d.title, d.verify, d.signerName, ...(d.heading ?? []), ...(d.body ?? [])].join(' ').replaceAll('**', '').toLowerCase();
    this.hay.set(d, { key, text });
    return text;
  }

  /** Пошук у журналі: номер, назва, код перевірки, підписант, шапка й текст. Повертає id знайдених документів. */
  search(q, type = '') {
    const want = String(q ?? '').trim().toLowerCase().slice(0, 200);
    return this.store.list('docs').filter((d) => d.side === this.side && (!type || d.type === type) && this.haystack(d).includes(want)).map((d) => d.id);
  }

  // Указ скасовують указом, решту — актом свого органу
  annulAct(doc, position = this.me().position) {
    return { ogp: 'ПОСТ', court: 'СУД' }[this.side] ?? (doc?.label === 'УКЗ' ? 'УКЗ' : ['pm', 'vpm', 'kau', 'ka_head'].includes(position) ? 'РОЗ' : 'НАК');
  }

  // Анулювання — окремим актом (ст. 60.1 Закону про державні документи)
  annul(id, reason) {
    const doc = this.get(id);
    must(this.view(id).can.annul, 'Анулювати можна лише чинний документ.');
    const why = clean(reason, LONG).replace(/\.+$/, '');
    must(why.length >= 5, 'Вкажіть підставу анулювання.');
    const def = BY_KEY.act;
    const me = this.me();
    const sp = effective(me).has(doc.signerPos) ? doc.signerPos : me.position;
    const fields = {
      act: this.annulAct(doc, sp), title: `Про анулювання документа ${doc.regNo}`,
      preamble: 'відповідно до статті 60.1 Закону штату NG «Про державні документи»,',
      points: [`Анулювати документ ${doc.regNo} «${doc.title}». Підстава: ${why}.`, 'Документ втрачає чинність з моменту оприлюднення цього акта.'],
    };
    const act = this.publish(def, fields, { ...this.build(def, fields, sp), classification: doc.public ? 'ОФІЦІЙНИЙ' : 'ДЛЯ СЛУЖБОВОГО КОРИСТУВАННЯ' });
    act.public = doc.public;
    Object.assign(doc, { status: 'annulled', annul: { at: now(), reason: why, docId: act.id, docNo: act.regNo } });
    this.store.save();
    return act;
  }

  remove(id) {
    const doc = this.get(id);
    const label = doc.side === this.side ? doc.label : null;
    const n = label && this.countOf(label, doc.regNo);
    // Видалено останній номер — він знову вільний
    if (n && this.store.data.counters[this.counterKey(label)] === n) this.store.data.counters[this.counterKey(label)] = n - 1;
    for (const c of [...this.store.list('cases'), ...this.store.list('pcases')]) c.docs = (c.docs ?? []).filter((x) => x !== id);
    this.store.remove('docs', id);
    this.store.save();
  }

  /** Документ повернувся в журнал: наступний номер — після нього, якщо нумерацію відтоді не почали спочатку. */
  recount(doc) {
    const n = doc.label && this.countOf(doc.label, doc.regNo);
    if (!n || doc.publishedAt < (Number(this.rule(doc.label).since) || 0)) return;
    const key = this.counterKey(doc.label);
    if (n > (this.store.data.counters[key] ?? 0)) this.store.data.counters[key] = n;
  }

  /** Чи правили текст вручну. У документах до версії 1.1 позначки немає: порівнюємо з текстом форми. */
  isManual(doc) {
    if (typeof doc.manual === 'boolean') return doc.manual;
    try { return this.build(this.def(doc.type), doc.fields).body.join('\n') !== doc.body.join('\n'); } catch { return true; }
  }

  /** Що потребує уваги сьогодні: строки документів (минули або спливають за добу) і строки справ. */
  today(within = 24 * H) {
    const t = now();
    const docs = this.store.list('docs').filter((d) => d.side === this.side && d.due && !d.done && d.status === 'published' && d.due - t <= within)
      .map((d) => ({ kind: 'doc', id: d.id, no: d.regNo, title: d.title || BY_KEY[d.type]?.title || '', what: 'строк виконання', at: d.due, late: d.due < t }));
    return [...docs, ...this.court.deadlines(this.side, within)].sort((a, b) => a.at - b.at);
  }

  setDone(id, done) { this.get(id).done = Boolean(done); this.store.save(); }
}

module.exports = { Docs, LawError, ME, GAP, noLinks };
