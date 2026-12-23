// Кадрові акти всіх органів. Вид акта (наказ, розпорядження, указ, розпорядження судді) залежить від того, хто підписує.
const { F } = require('./fields');
const { POS, MINISTRIES, MINISTERS, APPOINT, REPRIMANDS, VIOLATIONS, posTitle, posTitleGen } = require('./positions');
const { L, GENITIVE, DECREE, numbered, who } = require('./text');
const { must } = require('./util');

const GAP = '……';
const TOP = ['pm', 'vpm', 'kau'];
const INACTIVE = 'Неактивність понад 3 календарні дні без схваленої відпустки (п. 4.3 Правил лідерів)';
const GROUNDS = ['За власним бажанням', 'Накопичення трьох доган (3/3)', 'Систематичне невиконання обов’язків', 'Прогул понад 3 календарні дні', 'Перебування у стані сп’яніння', 'Одноразове грубе порушення дисципліни', 'Передача посвідчення іншій особі', 'Розкрадання державного майна', 'Невідповідність посаді', 'Скорочення штату', INACTIVE];

// ───────── посада у списку: «dep_min:mf» — заступник Міністра фінансів ─────────
const post = (v) => { const [position, ministry] = String(v ?? '').split(':'); return { position, ministry: ministry ?? null }; };
const postName = (v) => { const p = post(v); return p.position ? posTitle(p.position, p) : GAP; };
const postGen = (v) => { const p = post(v); return p.position ? posTitleGen(p.position, p) : GAP; };
const POSTS = Object.keys(POS).flatMap((k) => (k === 'dep_min' ? Object.keys(MINISTRIES).map((m) => `${k}:${m}`) : [k]));
const postOptions = (keys) => keys.map((v) => [v, postName(v)]);
const isLawyer = (position) => POS[position]?.dept === 'ka' && position !== 'ka_head';

// ───────── хто має право (eff — повноваження того, хто підписує) ─────────
const has = (eff, ...keys) => keys.some((k) => eff.has(k));
const ministerOf = (eff, ministry) => eff.has(MINISTRIES[ministry].minister) && !eff.has('dep_min');
const appointer = (eff, position) => APPOINT[position]?.by.find((k) => eff.has(k));
// Вищі посади Прем’єр-міністр призначає окремим указом
const canAppoint = (eff, v) => {
  const { position, ministry } = post(v);
  const by = appointer(eff, position);
  return Boolean(by) && APPOINT[position].act !== 'УКЗ' && (!MINISTERS.includes(by) || ministerOf(eff, ministry));
};
/** Стягнення й відсторонення (ст. 26 Статуту ДВВ, ст. 11 і 14 Закону про судоустрій). */
const canDiscipline = (eff, v) => {
  const { position, ministry } = post(v);
  const { dept } = POS[position];
  if (['pm', 'gp', 'judge_appeal'].includes(position)) return false;
  if (position === 'vpm') return eff.has('pm') && !eff.has('vpm');
  if (dept === 'ogp') return eff.has('gp') || (eff.has('gp_dep') && position !== 'gp_dep');
  if (dept === 'court') return eff.has('judge_appeal');
  if (has(eff, 'pm', 'vpm')) return true;
  if (position === 'dep_min') return ministerOf(eff, ministry);
  if (dept === 'udo') return eff.has('udo_head') && position !== 'udo_head';
  if (dept === 'ka') return eff.has('min_mju') || (eff.has('ka_head') && position !== 'ka_head');
  if (dept === 'academy') return has(eff, 'udo_head', 'ka_head', 'kau');
  return dept === 'sec' && eff.has('kau');
};
const canSuspend = (eff, v) => {
  const { position } = post(v);
  // Адвоката — Міністр юстиції, суддю — ухвала Апеляційного суду
  return position !== 'judge' && canDiscipline(eff, v) && (!isLawyer(position) || eff.has('min_mju'));
};
const canDismiss = (eff, v) => {
  const { position, ministry } = post(v);
  if (has(eff, 'pm', 'vpm')) return position !== 'pm' && !(position === 'vpm' && eff.has('vpm'));
  if (isLawyer(position)) return eff.has('min_mju');
  if (position === 'judge_appeal') return false;
  if (POS[position].dept === 'court') return eff.has('judge_appeal');
  if (position === 'dep_min') return ministerOf(eff, ministry);
  return Boolean(appointer(eff, position));
};
const allowed = (right) => (eff) => POSTS.filter((v) => right(eff, v));

// ───────── бланк ─────────
const actOf = (pos) => (['pm', 'vpm', 'kau', 'ka_head'].includes(pos) ? 'РОЗ' : ['judge', 'judge_appeal'].includes(pos) ? 'СУД' : 'НАК');
const heading = (act, a) => ({ УКЗ: DECREE, РОЗ: ['РОЗПОРЯДЖЕННЯ', GENITIVE[a.signerPos] ?? ''], СУД: ['РОЗПОРЯДЖЕННЯ', 'судді'] }[act] ?? ['НАКАЗ']);
/** text(f, a) → [преамбула, пункти]; act(f, a) — вид акта. */
const personnel = ({ text, act = (f, a) => actOf(a.signerPos), ...def }) => ({
  index: 'НАК', group: 'hr', indexOf: act, ...def,
  heading: (f, a) => heading(act(f, a), a),
  body: (f, a) => {
    const kind = act(f, a);
    const [preamble, list] = text(f, a);
    return kind === 'НАК'
      ? [`Я, ${a.signerTitle} **${a.signerName}**, ${preamble[0].toLowerCase()}${preamble.slice(1)} **наказую:**`, ...numbered(list)]
      : [preamble, kind === 'УКЗ' ? 'ПОСТАНОВЛЯЮ:' : 'ЗОБОВ’ЯЗУЮ:', ...numbered(list)];
  },
});
const reason = (f) => (f.reason ? [`Підстава: ${f.reason}.`] : []);
const someone = () => F.citizen('person', 'Щодо кого', { req: true, passport: false });

// ───────── груповий акт: кілька людей в одному документі ─────────
const GROUP_MAX = 30;
/** Усі люди документа: основна особа (key) і рядки списку «more» (кожен рядок — { [key]: людина, … }). */
const everyone = (f, key = 'person') => [f[key] ? f : null, ...(f.more ?? []).map((r) => (r[key] ? { ...f, ...r } : null))].filter(Boolean);
const many = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'особа' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'особи' : 'осіб');
/** «Петро Новак», «Петро Новак та Ганна Сторонь», «Петро Новак та ще 4 особи». */
const names = (list) => {
  const n = list.map((p) => p?.name ?? GAP);
  return n.length <= 2 ? n.join(' та ') : `${n[0]} та ще ${n.length - 1} ${many(n.length - 1)}`;
};
const roll = (list, line) => list.map((r, i) => `${i + 1}) ${line(r)}`).join('; ');
const more = (fields, hint) => F.list('more', 'Ще люди в цьому ж документі', fields, { maxRows: GROUP_MAX, hint });
const from = (right) => F.sel('from', 'Посада особи', postOptions(POSTS), { req: true, allow: allowed(right) });
const kindOf = (o) => F.sel('kind', 'Вид стягнення', Object.entries(REPRIMANDS).map(([k, r]) => [k, r.name]), { req: true, ...o });

// ───────── прийняття ─────────
const UNITS = {
  ogp: { head: 'gp', name: 'Офіс Генерального прокурора', of: 'Офісу Генерального прокурора', trainee: 'Стажера прокуратури' },
  ka: { head: 'ka_head', name: 'Державна Колегія Адвокатів', of: 'Державної Колегії Адвокатів', trainee: 'Стажера адвокатури' },
  udo: { of: 'Управління державної охорони', trainee: 'Стажера' },
};
const HIRE = [
  { v: 'trainee', l: 'Стажер (апарат ДВВ)', by: [] },
  { v: 'trainee_udo', l: 'Стажер УДО', unit: 'udo', by: ['udo_head', 'udo_dep'] }, { v: 'udo_agent', l: 'Агент УДО — після заліку', unit: 'udo', by: ['udo_head'], entry: true },
  { v: 'trainee_ka', l: 'Стажер адвокатури', unit: 'ka', by: ['ka_head', 'ka_dep'] }, { v: 'lawyer', l: 'Адвокат — після іспиту, за погодженням з Міністром юстиції', unit: 'ka', by: ['ka_head'], entry: true },
  { v: 'trainee_pros', l: 'Стажер прокуратури', unit: 'ogp', by: ['gp', 'gp_dep'] }, { v: 'pros', l: 'Прокурор — після іспиту', unit: 'ogp', by: ['gp'], entry: true },
];
const hireText = (f) => {
  const job = HIRE.find((x) => x.v === f.to) ?? HIRE[0];
  const unit = UNITS[job.unit];
  return [`Відповідно до статті 3.2 ${L.dvv}, за результатами перевірки документів (паспорт, медична карта, відсутність судимостей)${job.entry ? ' та кваліфікаційного іспиту' : ''},`, [
    (() => {
      const where = `на службу ${unit ? `до ${unit.of}` : 'до апарату Державної Виконавчої Влади'} на посаду ${job.entry ? `«${POS[job.v].title}»` : `${unit?.trainee ?? 'Стажера'} з випробувальним терміном`}`;
      const all = everyone(f);
      return all.length > 1 ? `Прийняти ${where} таких осіб: ${roll(all, (r) => who(r.person))}.` : `Прийняти ${who(f.person)} ${where}.`;
    })(),
    ...(job.v === 'lawyer' ? ['Призначення погоджено з Міністром юстиції (ст. 3.2.2 Закону про ДВВ); службове Адвокатське свідоцтво видається з моменту призначення (ст. 8.3 Закону про адвокатуру).'] : []),
    job.entry ? 'Особа набуває повноважень за посадою з моменту оприлюднення цього акта.'
      : unit?.head ? `До складання кваліфікаційного заліку стажер проходить стажування в ${unit.name} під керівництвом: ${POS[unit.head].title} та призначені наставники.`
        : 'До складання кваліфікаційного заліку Стажер підпорядковується Керівнику Апарату Уряду та призначеним інструкторам (ст. 3.2.3).',
    'Секретаріату Апарату Уряду внести особу до реєстру державних службовців та видати службове посвідчення.',
  ]];
};

const DISCIPLINE = ['pm', 'vpm', 'kau', ...MINISTERS, 'udo_head', 'ka_head', 'gp', 'gp_dep', 'judge_appeal'];
const byJustice = (f, a) => a.signerPos === 'min_mju' && isLawyer(post(f.from).position);
const purge = (f) => String(f.ground ?? '').startsWith(INACTIVE);

const PERSONNEL = [
  personnel({
    key: 'hr_hire', title: 'Прийняття на службу', law: 'ст. 3.2 Закону про ДВВ; ст. 3.2 Статуту ДВВ', issuers: [...TOP, 'udo_head', 'udo_dep', 'ka_head', 'ka_dep', 'gp', 'gp_dep'],
    act: (f, a) => (TOP.includes(a.signerPos) || POS[a.signerPos].dept === 'ka' ? 'РОЗ' : 'НАК'),
    fields: [
      F.citizen('person', 'Кого приймають', { req: true }),
      F.sel('to', 'На посаду', HIRE.map((x) => [x.v, x.l]), { req: true, allow: (eff) => HIRE.filter((x) => has(eff, ...TOP, ...x.by)).map((x) => x.v) }),
      more([F.citizen('person', 'Кого ще приймають', { req: true })], 'Груповий наказ: усіх приймають на ту саму посаду'),
    ],
    titleOf: (f) => `Про прийняття на службу ${names(everyone(f).map((r) => r.person))}`,
    text: hireText,
  }),
  personnel({
    key: 'hr_appoint', title: 'Призначення / переведення на посаду', law: 'Система підвищення ДВВ; ст. 6.1 Закону про ДВВ; ст. 12.2, 14.2 Закону про судоустрій',
    issuers: [...new Set(Object.values(APPOINT).filter((x) => x.act !== 'УКЗ').flatMap((x) => x.by))], deputies: [],
    act: (f, a) => {
      const { position } = post(f.to);
      return position === 'dep_min' && a.eff.has('pm') ? 'УКЗ' : APPOINT[position]?.act ?? actOf(a.signerPos);
    },
    fields: [
      F.citizen('person', 'Кого призначають', { req: true }),
      F.sel('to', 'На посаду', postOptions(POSTS.filter((v) => (APPOINT[post(v).position]?.act ?? 'УКЗ') !== 'УКЗ')), { req: true, allow: allowed(canAppoint) }),
      F.sel('from', 'Теперішня посада', postOptions(POSTS), { hint: 'Якщо вона не нижча за нову, у назві буде «Про переведення»' }),
      F.text('approvedBy', 'Письмове погодження — посада, ім’я', { hint: 'Потрібне для заступників УДО й КА, адвоката та судового секретаря (якщо призначає суддя першої інстанції)' }),
      F.text('basis', 'Додаткова підстава у вступі', { hint: 'Допишеться після посилання на закон' }),
      F.text('reason', 'Підстава'),
    ],
    validate: (f, a) => {
      must(canAppoint(a.eff, f.to), 'На цю посаду ви не призначаєте.');
      const rule = APPOINT[post(f.to).position];
      const approve = rule.approveFor?.[a.signerPos] ?? rule.approve;
      must(!approve || f.approvedBy, `Потрібне письмове погодження: ${POS[approve]?.title} (${rule.law}).`);
    },
    titleOf: (f) => {
      const [to, old] = [f.to, f.from].map((v) => POS[post(v).position]?.level ?? 0);
      return `Про ${!f.from || !f.to || to > old ? 'призначення' : 'переведення'} ${f.person.name} на посаду ${postGen(f.to)}`;
    },
    text: (f) => [`Відповідно до ${APPOINT[post(f.to).position]?.law ?? GAP}${f.approvedBy ? ` за письмовим погодженням: ${f.approvedBy}` : ''}${f.basis ? `, ${f.basis}` : ''},`, [
      `Призначити ${who(f.person)} на посаду ${postGen(f.to)}.`, ...reason(f), 'Секретаріату Апарату Уряду внести зміни до реєстру державних службовців.',
    ]],
  }),
  personnel({
    key: 'hr_reprimand', title: 'Догана або зауваження', law: 'ст. 24–28 Статуту ДВВ; ст. 11.1, 14.2 Закону про судоустрій', issuers: DISCIPLINE, deputies: ['mju'],
    fields: [
      someone(), from(canDiscipline), kindOf(),
      F.bool('second', 'Це друге усне зауваження (прирівнюється до письмової догани, ст. 24.1)', { showIf: { k: 'kind', v: 'remark' } }),
      F.num('had', 'Скільки балів доган уже є (0–3)', { min: 0, max: 3, value: 0 }),
      F.text('violation', 'Порушення', { req: true, suggest: VIOLATIONS }),
      F.text('details', 'Обставини'),
    ],
    validate: (f, a) => {
      must(canDiscipline(a.eff, f.from), 'До цієї посади ви стягнень не застосовуєте.');
      must(f.kind !== 'strict' || !a.eff.has('kau'), 'Керівник Апарату Уряду застосовує лише усні зауваження та письмові догани (ст. 26.2 Статуту ДВВ).');
    },
    titleOf: (f) => `Про дисциплінарне стягнення: ${f.person.name}`,
    text: (f) => {
      const merged = f.kind === 'remark' && f.second;
      const final = merged ? 'written' : f.kind;
      const total = Math.min(3, (f.had ?? 0) + (REPRIMANDS[final]?.points ?? 0));
      const label = !final ? GAP : final === 'remark' ? 'усне зауваження' : `${REPRIMANDS[final].name.toLowerCase()} (${total}/3)`;
      return [`За порушення: ${f.violation}${f.details ? ` — ${f.details}` : ''} (ст. 25 Статуту ДВВ), відповідно до статей 24 та 26 Статуту ДВВ,`, [
        `Оголосити ${who(f.person)}, ${postName(f.from)}, — ${label}.${merged ? ' Друге усне зауваження прирівняно до письмової догани (ст. 24.1).' : ''}`,
        'Строк зняття стягнення — 7 календарних днів. До зняття стягнення блокує підвищення та нарахування премій (ст. 24.1, 27.1).',
        'Стягнення може бути оскаржене керівництву протягом 24 годин або до Суду першої інстанції протягом 48 годин з моменту ознайомлення (ст. 28.1).',
      ]];
    },
  }),
  personnel({
    key: 'hr_lift', title: 'Зняття або скасування стягнення', law: 'ст. 27–28 Статуту ДВВ', issuers: DISCIPLINE, deputies: ['mju'],
    fields: [
      F.sel('action', 'Рішення', [['lift', 'Зняти достроково за рапортом'], ['cancel', 'Скасувати за скаргою']], { req: true }),
      someone(), kindOf({ showIf: { k: 'action', v: 'lift' } }),
      F.text('repNo', 'Номер акта про стягнення', { hint: 'Напр.: НАК-012' }),
      F.text('reason', 'Підстава'),
    ],
    titleOf: (f) => `Про ${f.action === 'cancel' ? 'скасування' : 'зняття'} дисциплінарного стягнення: ${f.person.name}`,
    text: (f) => (f.action === 'cancel'
      ? ['Розглянувши скаргу на дисциплінарне стягнення, відповідно до статті 28 Статуту ДВВ,', [`Скасувати стягнення${f.repNo ? ` ${f.repNo}` : ''}, оголошене ${who(f.person)}.`, ...reason(f)]]
      : ['Розглянувши рапорт про виконання нормативів (ст. 27.2 Статуту ДВВ),', [`Зняти з ${who(f.person)} стягнення «${REPRIMANDS[f.kind]?.name ?? GAP}»${f.repNo ? ` (${f.repNo})` : ''} достроково.`, ...reason(f)]]),
  }),
  personnel({
    key: 'hr_suspend', title: 'Тимчасове відсторонення', law: 'ст. 13 Трудового кодексу; ст. 24, 26.2 Статуту ДВВ; ст. 27.1 Закону про адвокатуру', issuers: DISCIPLINE, deputies: ['mju'],
    fields: [someone(), from(canSuspend), F.num('hours', 'Строк відсторонення, годин', { req: true, min: 1, max: 168, value: 72, hint: 'До 72 годин; Керівник Апарату Уряду — до 48; адвоката — до 7 днів' }), F.text('ground', 'Підстава', { req: true })],
    validate: (f, a) => {
      const { position } = post(f.from);
      must(position !== 'judge', 'Суддю відсторонюють ухвалою Апеляційного суду (ст. 11.2 Закону про судоустрій): документ «Ухвала суду».');
      must(canSuspend(a.eff, f.from), 'Цю посадову особу ви не відсторонюєте.');
      const max = isLawyer(position) ? 168 : a.eff.has('kau') ? 48 : 72;
      must(f.hours <= max, `Відсторонення — не більше ${max} годин.`);
    },
    titleOf: (f) => `Про тимчасове відсторонення ${f.person.name}`,
    text: (f, a) => [byJustice(f, a) ? `Відповідно до статті 27.1 ${L.adv},` : 'На час проведення службової перевірки, відповідно до статті 24 Статуту ДВВ та статті 13 Трудового кодексу штату NG,', [
      `Тимчасово відсторонити ${who(f.person)}, ${postName(f.from)}, від виконання посадових обов’язків строком на ${f.hours ?? 72} год.`,
      `Підстава: ${f.ground}.`,
      'На період відсторонення здати службове посвідчення, зброю та майно. Якщо порушення не підтвердиться — поновити в повному обсязі.',
    ]],
  }),
  personnel({
    key: 'hr_dismiss', title: 'Звільнення зі служби', law: 'ст. 12 Трудового кодексу; ст. 24–25 Статуту ДВВ; ст. 27.2 Закону про адвокатуру', issuers: DISCIPLINE.filter((k) => !['ka_head', 'gp_dep'].includes(k)), deputies: ['mju'],
    act: (f, a) => (purge(f) && ['judge', 'judge_appeal', 'gp'].includes(f.from) ? 'УКЗ' : actOf(a.signerPos)),
    fields: [
      someone(), from(canDismiss), F.text('ground', 'Підстава', { req: true, suggest: GROUNDS, hint: 'Оберіть зі списку або впишіть свою' }),
      more([F.citizen('person', 'Кого ще звільняють', { req: true, passport: false }), from(canDismiss)], 'Груповий наказ: з тією самою підставою, напр. за неактивність'),
    ],
    validate: (f, a) => { for (const r of everyone(f)) dismissable(r, a); },
    titleOf: (f) => `Про звільнення ${names(everyone(f).map((r) => r.person))}`,
    text: (f, a) => [
      purge(f) ? 'Відповідно до пункту 4.3 Офіційних правил лідерів проєкту NG (звільнення за неактивність) та статті 12 Трудового кодексу штату NG,'
        : byJustice(f, a) ? `Відповідно до статті 27.2 ${L.adv},` : 'Відповідно до статті 12 Трудового кодексу штату NG та статей 24–25 Статуту ДВВ,', [
        everyone(f).length > 1
          ? `Звільнити: ${roll(everyone(f), (r) => `${who(r.person)} з посади ${postGen(r.from)}`)}. Підстава: ${f.ground}.`
          : `Звільнити ${who(f.person)} з посади ${postGen(f.from)}. Підстава: ${f.ground}.`,
        'Службове посвідчення вилучити та анулювати; зброю, майно й амуніцію повернути на склад (ст. 15 Закону про державні документи).',
        'Секретаріату Апарату Уряду внести зміни до реєстру державних службовців.',
      ]],
  }),
];

/** Чи може підписант звільнити цю особу з цієї посади (для кожної людини групового наказу). */
function dismissable(f, a) {
  must(f.from, `Оберіть посаду: ${f.person?.name ?? 'особа'}.`);
  must(canDismiss(a.eff, f.from), 'Звільняє посадова особа, яка призначає на цю посаду, або Прем’єр-міністр / Віцепрем’єр-міністр.');
  const { position } = post(f.from);
  if (purge(f)) { must(a.eff.has('pm'), 'Звільнення за неактивність (п. 4.3 Правил лідерів) здійснює лідер ДВВ — Прем’єр-міністр.'); return; }
  must(!['judge_appeal', 'gp'].includes(position), 'Суддю Апеляційного суду й Генерального прокурора звільняють лише рішенням керівників державних організацій на засіданні (ч. 3 ст. 91 Конституції).');
  if (!a.eff.has('pm')) return;
  must(!['court', 'ogp'].includes(POS[position].dept), 'Суддів і прокурорів Уряд звільняє лише за неактивність (п. 4.3 Правил лідерів).');
  must(!isLawyer(position), 'Державного адвоката звільняє наказом Міністр юстиції за поданням Голови Колегії Адвокатів (ст. 27.2 Закону про адвокатуру).');
}

module.exports = { PERSONNEL, HIRE, POSTS, postName, everyone, names, roll, more, GROUP_MAX };
