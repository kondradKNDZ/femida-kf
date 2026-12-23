// Справи: судові (номер «1-001/2026», засідання, стан) і прокурорські (матеріали від силових структур, строк 48 годин).
const { now, H, must, clean, year, kyivParse, LONG } = require('./util');

const KINDS = {
  civil: 'Позовна заява (цивільна, трудова, майнова, до держави)',
  private: 'Заява потерпілого (приватне обвинувачення)',
  complaint: 'Скарга на дії / рішення слідчого, прокурора, посадової особи',
  admin: 'Оскарження адмінстягнення, дисциплінарного наказу, звільнення, Чорного списку',
  constitutional: 'Конституційне подання',
  appeal: 'Апеляційна скарга',
  criminal: 'Кримінальне провадження (обвинувальний акт)',
  warrant: 'Клопотання про видачу судового ордера',
};
const STATUS = {
  filed: 'Подано — очікує реєстрації', registered: 'Зареєстровано', opened: 'Відкрито провадження', hearing: 'Призначено засідання',
  no_motion: 'Без руху — 48 год на усунення', refused: 'Відмовлено у відкритті', returned: 'Повернуто', decided: 'Ухвалено рішення — строк апеляції',
  in_force: 'Набрало законної сили', appealed: 'Оскаржено в апеляції', granted: 'Ордер видано', denied: 'Клопотання відхилено', closed: 'Провадження закрито',
};
const FROM = ['НПУ', 'СБУ', 'ДБР', 'НГУ', 'ДВК', 'ЕМД', 'ТСН', 'інше'];
const PSTATUS = { review: 'На розгляді', opened: 'Провадження відкрито', court: 'Передана до суду', rejected: 'Відхилена' };
const PTERM = 48 * H;

/** Обвинувачені, паспорт і стаття з тексту обвинувального акта (як на порталі). */
function parseIndictment(raw) {
  const text = String(raw ?? '');
  const named = [...new Set([...text.matchAll(/Визнати\s+\*\*([^*]{3,60})\*\*/gi)].map((m) => m[1].trim()).filter((s) => /\p{L}/u.test(s)))];
  const first = text.match(/\*\*([^*]{3,60})\*\*/)?.[1]?.trim();
  const names = named.length ? named : first && /\p{L}/u.test(first) ? [first] : [];
  return {
    count: Math.max(1, names.length), name: names.join(', ') || 'зазначено в обвинувальному акті',
    passport: names.length > 1 ? '' : text.match(/(?:паспорт|шеврон)\S*\s*(?:№\s*)?\**(\d{1,7})/i)?.[1] ?? '',
    articles: names.length > 1 ? null : text.replace(/\*\*/g, '').match(/ч\.?\s*\d+\s*ст\.?\s*\d+[\d.]*|ст\.?\s*\d+[\d.]*/i)?.[0] ?? null,
  };
}

class Court {
  constructor(store) { this.store = store; }

  // ---------- номер справи ----------
  noKey(c) { return `СПР-${c.court === 'appeal' ? 'А' : '1'}/${year()}`; }
  peekNo(c) { return c.no || `${c.court === 'appeal' ? 'А' : '1'}-${String((this.store.data.counters[this.noKey(c)] ?? 0) + 1).padStart(3, '0')}/${year()}`; }

  // Справу без номера реєструє перший судовий акт у ній — на суддю, який його підписав
  ensureRegistered(c, judge) {
    if (!c.no) {
      c.no = this.peekNo(c);
      this.store.data.counters[this.noKey(c)] = (this.store.data.counters[this.noKey(c)] ?? 0) + 1;
    }
    c.judgeId ??= judge.id;
    c.judgeName ||= judge.name;
    if (c.status === 'filed') c.status = 'registered';
  }

  // ---------- картки справ ----------
  saveCase(input) {
    const old = input.id ? this.store.get('cases', input.id) : null;
    must(!input.id || old, 'Справу не знайдено.');
    const title = clean(input.title, 200);
    must(KINDS[input.kind], 'Оберіть вид справи.');
    must(title, 'Вкажіть предмет справи.');
    const defendant = clean(input.defendantName, 200);
    const next = {
      court: input.court === 'appeal' ? 'appeal' : 'first', kind: input.kind, title, no: clean(input.no, 40).replace(/^№\s*/, '') || null,
      plaintiff: { name: clean(input.plaintiffName, 120), passport: clean(input.plaintiffPassport, 20), personId: input.prosecutorId || null },
      defendant: { name: defendant, passport: clean(input.defendantPassport, 20) }, accusedCount: Math.max(1, defendant.split(',').filter((x) => x.trim()).length),
      status: STATUS[input.status] ? input.status : old?.status ?? 'filed', notes: clean(input.notes, LONG),
      hearing: input.hearingAt ? { at: kyivParse(input.hearingAt), place: clean(input.hearingPlace, 200) } : null,
    };
    must(next.plaintiff.name, next.kind === 'criminal' ? 'Вкажіть сторону обвинувачення.' : 'Вкажіть позивача або заявника.');
    // Вписаний вручну номер звичного вигляду — наступний рахується від нього
    const n = next.no !== old?.no && next.no?.match(/^(А|1)-(\d{1,6})\/(\d{4})$/);
    if (n && n[1] === (next.court === 'appeal' ? 'А' : '1') && Number(n[3]) === year()) this.store.data.counters[this.noKey(next)] = Number(n[2]);
    if (next.no && next.status === 'filed') next.status = 'registered';
    const c = old ? Object.assign(old, next) : this.store.insert('cases', { ...next, docs: [], judgeId: null, judgeName: null });
    this.store.save();
    return c;
  }

  savePcase(input) {
    const old = input.id ? this.store.get('pcases', input.id) : null;
    must(!input.id || old, 'Справу не знайдено.');
    const title = clean(input.title, 200);
    must(title, 'Вкажіть назву або суть справи.');
    const next = {
      no: clean(input.no, 60), title, from: FROM.includes(input.from) ? input.from : 'інше', receivedAt: kyivParse(input.receivedAt) || old?.receivedAt || now(),
      materials: clean(input.materials, LONG), status: PSTATUS[input.status] ? input.status : old?.status ?? 'review',
    };
    const c = old ? Object.assign(old, next) : this.store.insert('pcases', { ...next, docs: [] });
    this.store.save();
    return c;
  }

  // ---------- строки ----------
  /** Строки справ: що вже минуло або настає протягом within. Засідання й апеляція — лише майбутні: минулі вже не нагадують. */
  deadlines(side, within = 24 * H) {
    const t = now();
    const soon = (at, late = true) => at && at - t <= within && (late || at >= t);
    const row = (kind, c, what, at) => ({ kind, id: c.id, no: c.no || '', title: c.title, what, at, late: at < t, event: what === 'засідання' });
    if (side === 'ogp') {
      return this.store.list('pcases').filter((c) => ['review', 'opened'].includes(c.status) && soon(c.receivedAt + PTERM))
        .map((c) => row('pcase', c, 'строк рішення (48 год)', c.receivedAt + PTERM));
    }
    if (side !== 'court') return [];
    const out = [];
    for (const c of this.store.list('cases')) {
      if (c.status === 'hearing' && soon(c.hearing?.at, false)) out.push(row('case', c, 'засідання', c.hearing.at));
      if (c.status === 'no_motion' && soon(c.noMotionUntil)) out.push(row('case', c, 'строк усунення недоліків', c.noMotionUntil));
      if (c.status === 'decided' && soon(c.appealUntil, false)) out.push(row('case', c, 'строк апеляції', c.appealUntil));
    }
    return out;
  }

  // ---------- що змінює підписаний документ ----------
  onSigned(def, doc, me, options) {
    const c = doc.fields.case ? this.store.get('cases', doc.fields.case) : null;
    if (c) {
      (c.docs ??= []).push(doc.id);
      if (def.effect === 'ruling') this.ruling(c, doc, me);
      if (def.effect === 'decision') this.decision(c, me);
      if (def.effect === 'warrant') c.status = 'granted';
    }
    if (def.effect === 'indictment') this.indictment(doc, me);
    const pc = options.pcase ? this.store.get('pcases', options.pcase) : null;
    if (!pc) return;
    (pc.docs ??= []).push(doc.id);
    if (doc.type === 'obv') pc.status = 'court';
    else if (doc.type === 'post' && doc.fields.kind === 'close') pc.status = 'rejected';
    else if (doc.type === 'post' && ['open', 'accept'].includes(doc.fields.kind) && pc.status === 'review') pc.status = 'opened';
  }

  ruling(c, doc, me) {
    this.ensureRegistered(c, me);
    const f = doc.fields;
    if (['open', 'postpone'].includes(f.kind)) Object.assign(c, { status: 'hearing', hearing: { at: f.hearingAt, place: f.place } });
    else if (f.kind === 'nomotion') Object.assign(c, { status: 'no_motion', noMotionUntil: now() + 48 * H });
    else if (f.kind === 'refuse') c.status = 'refused';
    else if (f.kind === 'close') c.status = 'closed';
    else if (f.kind === 'grant' && c.kind === 'warrant') c.status = 'granted';
    else if (f.kind === 'deny' && c.kind === 'warrant') c.status = 'denied';
    else if (f.kind !== 'judge_suspend' && c.status === 'registered') c.status = 'opened';
  }

  decision(c, me) {
    this.ensureRegistered(c, me);
    const final = c.court === 'appeal';
    Object.assign(c, { status: final ? 'in_force' : 'decided', appealUntil: final ? null : now() + 48 * H });
  }

  // Обвинувальний акт одразу з’являється серед судових справ (коли в одному застосунку працюють і суд, і прокуратура)
  indictment(doc, me) {
    const x = parseIndictment(doc.fields.text);
    this.store.insert('cases', {
      no: null, court: doc.fields.court === 'appeal' ? 'appeal' : 'first', kind: 'criminal', accusedCount: x.count,
      title: `Обвинувачення ${x.name}${x.articles ? ` за ${x.articles}` : ''} (${doc.regNo})`,
      plaintiff: { name: 'Офіс Генерального прокурора штату NG', passport: '', personId: me.id }, defendant: { name: x.name, passport: x.passport },
      notes: clean(doc.fields.text, LONG), status: 'filed', hearing: null, docs: [doc.id], judgeId: null, judgeName: null,
    });
  }
}

module.exports = { Court, KINDS, STATUS, FROM, PSTATUS, PTERM, parseIndictment };
