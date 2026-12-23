// Каталог документів за законодавством штату NG: суд, прокуратура, службові; урядові — government.js, кадрові — personnel.js.
// Тексти, реквізити й перевірки перенесені з Державного порталу без змін.
const { F } = require('./fields');
const { MINISTERS, posTitle, posTitleGen } = require('./positions');
const { L, GENITIVE, DECREE, lines, numbered, points, ogpText, who } = require('./text');
const { GOVERNMENT, actBody } = require('./government');
const { PERSONNEL } = require('./personnel');
const { H, D, money, when, day, fail, must, now } = require('./util');

const PROS = ['gp', 'gp_dep', 'pros_sr', 'pros'];
const INSPECT_SUBJECTS = ['Службова документація', 'Знання кодексів особовим складом', 'Законність тримання в КПЗ', 'Зберігання зброї та складу'];
const JUDGES = ['judge', 'judge_appeal'];
const LEADERS = ['pm', 'vpm', 'kau', ...MINISTERS, 'udo_head', 'gp', 'ka_head', 'npu_head'];
const ORGS = ['НПУ', 'СБУ', 'ДБР', 'НГУ', 'ДВК', 'ЕМД', 'УДО', 'ДВВ (апарат)'];
const POST_TITLE = {
  open: 'Про відкриття кримінального провадження', accept: 'Про прийняття справи до документообігу ОГП', permit: 'Про надання дозволу на проведення слідчих дій',
  close: 'Про закриття кримінального провадження', release: 'Про негайне звільнення затриманої особи', kpz: 'Про погодження поміщення до КПЗ',
  short: 'Про погодження скороченого провадження', requalify: 'Про перекваліфікацію статей', bring: 'Про примусовий привід на допит',
  suspend: 'Про тимчасове відсторонення посадової особи', immune: 'Про провадження щодо особи з недоторканністю', sp: 'Про проведення спеціальної операції',
  block: 'Про погодження блокування рахунків',
};
const OGP_TEXT = (where) => F.area('text', 'Текст документа', { req: true, rows: 14, hint: `Пишете все ${where}. Кожен рядок — окремий абзац; рядок, що починається з «- », — пункт списку. Жирний — **так**.` });
const ogpIntro = (a) => {
  const t = String(a.signerTitle ?? '').replace(/\s+штату NG\b/, '').trim();
  const who = /^(Прокурор|Старший прокурор)(?!\p{L})/u.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
  return `Я, ${who} штату NG **${a.signerName}**, керуючись чинною Конституцією штату NG, а також іншими нормативно-правовими актами штату NG,`;
};
const hoursText = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'години' : 'годин'}`;
const courtName = (pos) => (pos === 'judge_appeal' ? 'Апеляційний суд штату NG' : 'Суд першої інстанції штату NG');
const caseNo = (a, c) => c.no || a.app?.court?.peekNo?.(c) || c.inNo || '—';
const parties = (a, c) => {
  const pros = c.kind === 'criminal' && c.plaintiff?.personId ? a.db.get('people', c.plaintiff.personId) : null;
  const p = `${c.plaintiff?.name || '—'}${pros ? ` (прокурор ${pros.name})` : ''}`;
  const d = c.defendant?.name || '';
  if (c.kind === 'criminal') return `сторони обвинувачення — ${p}${d ? `; ${(c.accusedCount ?? 1) > 1 || d.includes(',') ? 'обвинувачених' : 'обвинуваченого'} — ${d}` : ''}`;
  if (c.kind === 'warrant') return `заявника — ${p}`;
  return `позивача (заявника) — ${p}${d ? `; відповідача — ${d}` : ''}`;
};

const mustRule = (a, c, what) => {
  if (c.judgeId === a.actor.id || a.has(['judge_appeal'])) return;
  if (!c.judgeId) { must(c.court !== 'appeal' && a.has(['judge']), 'Справу Апеляційного суду бере суддя Апеляційного суду.'); return; }
  fail(`${what} суддя, якому розподілено справу: ${c.judgeName ?? 'інший суддя'}.`);
};
const appealClause = (a, c, kind) => {
  const w = { vyr: ['Вирок', 'остаточним'], ukh: ['Ухвала', 'остаточною'], sud: ['Рішення', 'остаточним'] }[kind];
  const appeal = a.signerPos === 'judge_appeal' && (c ? c.court === 'appeal' : true);
  if (appeal) return `${w[0]} є ${w[1]}, набирає законної сили з моменту оприлюднення і оскарженню не підлягає (ст. 7.3, 24.2 ЗС).`;
  return {
    vyr: 'Вирок може бути оскаржений до Апеляційного суду штату NG протягом 48 годин з моменту оприлюднення (ст. 25.1 ЗС). Апеляція не зупиняє тримання під вартою.',
    ukh: 'Ухвала набирає законної сили з моменту оголошення. Може бути оскаржена протягом 48 годин з моменту оприлюднення на Державному порталі штату NG (ст. 25.1 ЗС).',
    sud: 'Рішення може бути оскаржене протягом 48 годин з моменту оприлюднення (ст. 25.1 ЗС).',
  }[kind];
};

const UKH_KINDS = ['open', 'nomotion', 'refuse', 'grant', 'deny', 'measure', 'recusal', 'close', 'judge_suspend', 'license_annul'];
const LICENSE = { k: 'kind', v: 'license_annul' };
const SUBMITTERS = ['min_mju', 'dep_min', 'ka_head', 'ka_dep', 'gp', 'gp_dep', 'pros_sr', 'pros', 'kau', 'pm', 'vpm'];
const LICENSE_GROUNDS = [
  'Визнання адвоката винним у вчиненні умисного злочину',
  'Пронесення, передача або спроба передачі особі під вартою заборонених предметів, зброї, набоїв, спецзасобів або нелегальних речовин',
  'Умисне розголошення адвокатської таємниці або державної таємниці',
  'Корупційна змова зі слідством на шкоду законним правам підзахисного',
];
const COMPOSITION = { k: 'kind', v: 'composition' };
const SEC_OR_BAILIFF = ['court_sec', 'udo_head', 'udo_dep', 'udo_off_sr', 'udo_off', 'udo_agent_sr', 'udo_agent'];
const NOT_COMPOSITION = { k: 'kind', v: UKH_KINDS };
const GUARDS = [
  { v: 'udo', l: 'Судові пристави УДО', acc: 'судових приставів Управління державної охорони', dat: 'приставам УДО' },
  { v: 'kord', l: 'Спецпідрозділ КОРД', acc: 'спецпідрозділ КОРД', dat: 'бійцям спецпідрозділу КОРД' },
  { v: 'sbu', l: 'Співробітники СБУ', acc: 'співробітників Служби безпеки (СБУ)', dat: 'співробітникам СБУ' },
];
const guardsOf = (g) => {
  const raw = [].concat(g ?? []).flatMap((x) => (x === 'Судові пристави УДО та спецпідрозділ КОРД' ? ['udo', 'kord'] : [GUARDS.find((y) => y.l === x)?.v ?? x]));
  const out = GUARDS.filter((y) => raw.includes(y.v));
  return out.length ? out : [GUARDS[0]];
};
const andList = (arr) => (arr.length > 1 ? `${arr.slice(0, -1).join(', ')} та ${arr.at(-1)}` : arr[0]);
const pass = (x) => `${x.name}${x.passport ? ` з номером паспорта ${x.passport}` : ''}`;
const POSTPONE = { k: 'kind', v: 'postpone' };
const POSTPONE_GROUNDS = [
  ['composition', 'Недостатній склад учасників судового засідання (ст. 18 ЗС)'],
  ['motion', 'Клопотання сторони про перенесення з поважної причини (ст. 17.3 ЗС)'],
  ['notice', 'Сторони не сповіщено належним чином — менш ніж за 24 години (ст. 17.2 ЗС)'],
  ['evidence', 'Витребування додаткових доказів або виклик свідків (ст. 19.1 ЗС)'],
  ['other', 'Інша поважна причина (зазначити нижче)'],
];
const ABSENT = [
  ['secretary', 'Судовий секретар / судовий пристав', 'судовий секретар (судовий пристав)'],
  ['prosecution', 'Сторона обвинувачення (прокурор)', 'сторона обвинувачення (прокурор)'],
  ['plaintiff', 'Позивач / потерпілий', 'позивач (потерпілий)'],
  ['defendant', 'Підсудний / відповідач', 'підсудний (відповідач)'],
  ['lawyer', 'Захисник (адвокат)', 'захисник (адвокат)'],
  ['dbr', 'Представник ДБР', 'представник Державного бюро розслідувань'],
  ['witness', 'Свідки / експерти, викликані судом', 'викликані судом свідки (експерти)'],
];
const postponeBody = (f, a, c) => {
  const no = caseNo(a, c);
  const was = c.hearing?.at ? `призначене на ${when(c.hearing.at)}` : 'призначене раніше';
  const absent = ABSENT.filter((x) => (f.absent ?? []).includes(x[0]));
  const has = (k) => absent.some((x) => x[0] === k);
  const criminal = c.kind === 'criminal';
  const urgent = ['criminal', 'warrant'].includes(c.kind);
  const found = {
    composition: `Судове засідання у справі № ${no}, ${was}, не може бути проведене: склад учасників судового засідання є недостатнім — відсутні ${absent.length ? andList(absent.map((x) => x[2])) : '……'}.`,
    motion: `${f.movant ? `${f.movant} подано` : 'Стороною подано'} письмове клопотання про перенесення судового засідання, ${was}, з поважної причини.`,
    notice: `Учасників справи не було належним чином сповіщено про судове засідання, ${was}, не пізніше ніж за 24 години до його початку.`,
    evidence: `Під час підготовки до розгляду справи виникла потреба витребувати додаткові докази або викликати додаткових свідків, що унеможливлює розгляд справи в засіданні, ${was}.`,
    other: `Судове засідання у справі № ${no}, ${was}, не може бути проведене з поважної причини.`,
  }[f.postponeGround] ?? '……';
  const motive = {
    composition: [
      `Статтею 18.1 ${L.court} визначено учасників судового засідання. За відсутності зазначених учасників розгляд справи по суті неможливий без порушення прав сторін.`,
      ...(has('lawyer') && criminal ? [`Розгляд кримінальних справ по суті без участі професійного захисника (адвоката) забороняється (ст. 18.2 ${L.court}).`] : []),
      ...(has('dbr') ? [`Участь представника ДБР у справах, досудове розслідування яких здійснювало Державне бюро розслідувань, є обов’язковою (ст. 18.1.1 ${L.court}).`] : []),
    ].join(' '),
    motion: `Сторона, яка належним чином сповіщена, але не може прибути на засідання з поважної причини, подає письмове клопотання про його перенесення не пізніше ніж за 2 години до початку (ст. 17.3 ${L.court}). Клопотання подано своєчасно, причину суд визнає поважною.`,
    notice: `Сповіщення сторін про дату, місце та час судового слухання здійснюється не пізніше ніж за 24 години до початку засідання (ст. 17.2 ${L.court}).`,
    evidence: `Заяви про витребування доказів і виклик додаткових свідків суд розглядає та ухвалює щодо них мотивоване рішення (ст. 19.1 ${L.court}).`,
    other: 'Обставини, що перешкоджають проведенню засідання, суд визнає поважними.',
  }[f.postponeGround] ?? '……';
  return [
    `${day(now())} ${courtName(a.signerPos)} у складі головуючого судді ${a.signerName}, розглянувши питання про проведення судового засідання у справі № ${no} «${c.title}» за участю ${parties(a, c)},`,
    'ВСТАНОВИВ:', found, ...lines(f.reason),
    'МОТИВИ:', motive,
    `Керуючись статтями 16, 17, 18, 22 ${L.court},`,
    'УХВАЛИВ:',
    ...numbered([
      `Відкласти судове засідання у справі № ${no}${c.hearing?.at ? `, призначене на ${when(c.hearing.at)}` : ''}.`,
      `Призначити судове засідання на ${when(f.hearingAt)}, місце: ${f.place || 'Зала судових засідань, Капітолій'}.`,
      `Судовому секретарю повідомити учасників справи про нову дату, час і місце засідання ${urgent ? 'невідкладно' : 'не пізніше ніж за 24 години до його початку'} (ст. 17.2 ${L.court}).`,
      ...(has('lawyer') && criminal ? [`Судовому секретарю надіслати до Державної Колегії Адвокатів обов’язковий судовий виклик для забезпечення явки захисника (ст. 18.2 ${L.court}).`] : []),
      ...(has('dbr') ? [`Судовому секретарю офіційно сповістити Державне бюро розслідувань про дату та час слухання (ст. 18.1.3 ${L.court}).`] : []),
      ...lines(f.extra),
      appealClause(a, c, 'ukh'),
    ]),
  ];
};

const compositionBody = (f, a, c) => {
  const no = caseNo(a, c);
  const sec = f.secretary ? a.db.get('people', f.secretary) : null;
  const pros = c.kind === 'criminal' && c.plaintiff?.personId ? a.db.get('people', c.plaintiff.personId) : null;
  const prosecution = f.prosecution || pros?.name || c.plaintiff?.name || '—';
  const fromCase = String(c.defendant?.name ?? '').split(/\s*,\s*/).filter((s) => s && !/зазначено/.test(s))
    .map((name, _, all) => ({ name, passport: all.length === 1 ? c.defendant?.passport ?? '' : '' }));
  const defense = (f.defense ?? []).length ? f.defense : fromCase;
  const criminal = c.kind === 'criminal';
  const others = lines(f.others);
  return [
    `${day(now())} ${courtName(a.signerPos)} у складі головуючого судді ${a.signerName}, керуючись Конституцією штату NG, статтями 2, 18 ${L.court} та чинними нормативно-правовими актами, у судовій справі № ${no} «${c.title}»,`,
    'УХВАЛИВ:',
    `Визначити процесуальний статус учасників судового засідання у справі № ${no} таким чином:`,
    `• Головуючий суддя: ${a.signerName}.`,
    ...(sec ? [`• ${sec.position === 'court_sec' ? 'Судовий секретар' : 'Судовий пристав'}: ${sec.name}.`] : []),
    `• ${criminal ? 'Сторона обвинувачення' : 'Позивач (заявник)'}: ${prosecution}.`,
    ...(defense.length === 1 ? [`• ${criminal ? 'Сторона захисту' : 'Відповідач'}: ${pass(defense[0])}${defense[0].role ? ` (${defense[0].role.toLowerCase()})` : ''}.`]
      : defense.length ? [`• ${criminal ? 'Сторона захисту' : 'Відповідач'}:`, ...defense.map((x, i) => `◦ ${i + 1}. ${pass(x)}${x.role ? ` (${x.role.toLowerCase()})` : ''}${i === defense.length - 1 ? '.' : ';'}`)] : []),
    ...(others.length ? ['• Інші учасники:', ...others.map((x, i) => `◦ ${i + 1}. ${x}${i === others.length - 1 ? '.' : ';'}`)] : []),
    ...numbered([
      ...(f.closed ? [`Розглядати справу в закритому судовому засіданні (${String(f.closedGround ?? '').toLowerCase()}, ст. 2.2 ${L.court}). Заборонити присутність та перебування в залі судового засідання будь-яким стороннім особам, крім визначених цією ухвалою учасників судового провадження.`] : []),
      (() => {
        const g = guardsOf(f.guard);
        const who = andList(g.map((x) => x.dat));
        const Who = who[0].toUpperCase() + who.slice(1);
        return `Покласти забезпечення безпеки, режиму засідання та охорони зали суду під час розгляду справи на ${andList(g.map((x) => x.acc))}. ${Who} надати повноваження ${f.closed
          ? 'здійснювати контроль допуску та негайно видаляти із зали суду осіб, не зазначених у цій ухвалі'
          : `підтримувати порядок у залі судового засідання та виконувати розпорядження головуючого судді, зокрема щодо видворення порушників (ст. 20.3 ${L.court})`}.`;
      })(),
      ...lines(f.extra),
      appealClause(a, c, 'ukh'),
    ]),
  ];
};

const headName = (a, id) => { const p = a.db.get('people', id); return p ? `${posTitle(p.position, p)} ${p.name}` : '—'; };

const TYPES = [
  {
    key: 'post', index: 'ПОСТ', sub: (f) => (f.kind === 'sp' ? 'СП' : null), group: 'prosecution', title: 'Постанова прокурора',
    law: 'ст. 40 Закону про державні документи; ст. 16–21 ЗП; ст. 47 ПК (ПОСТ-СП)', issuers: PROS,
    heading: () => ['ПОСТАНОВА'],
    fields: [
      F.sel('kind', 'Вид постанови (службове, на бланку не друкується)', [
        ['open', 'Відкриття кримінального провадження'], ['accept', 'Прийняття справи / кейс-файлу до документообігу ОГП'], ['permit', 'Дозвіл на проведення слідчих дій'],
        ['close', 'Закриття кримінального провадження'], ['release', 'Негайне звільнення безпідставно затриманої особи'], ['kpz', 'Погодження поміщення до КПЗ'],
        ['short', 'Погодження скороченого провадження'], ['requalify', 'Перекваліфікація статей'], ['bring', 'Примусовий привід на допит'],
        ['suspend', 'Тимчасове відсторонення посадової особи'], ['immune', 'Провадження щодо особи з недоторканністю'],
        ['sp', 'Проведення спеціальної операції (ПОСТ-СП)'], ['block', 'Погодження блокування рахунків (до 48 год)'], ['other', 'Інше'],
      ], { req: true, hint: 'Від нього — назва в журналі та етап справи прокуратури' }),
      F.person('person', 'Кого відсторонюють (для журналу)', { req: true, showIf: { k: 'kind', v: 'suspend' } }),
      F.sel('rank', 'Посадовий рівень', [['line', 'Рядовий, молодший або офіцерський склад'], ['lead', 'Керівний склад (командир підрозділу, керівник відомства, заступник)']], { req: true, showIf: { k: 'kind', v: 'suspend' } }),
      F.num('hours', 'Строк відсторонення, годин', { min: 1, max: 72, value: 72, showIf: { k: 'kind', v: 'suspend' } }),
      F.text('kf', 'Кейс-файл «КФ» №', { req: true, showIf: { k: 'kind', v: 'sp' } }),
      OGP_TEXT('після «… постановляю:»'),
    ],
    validate: (f, a) => {
      const top = a.has(['gp', 'gp_dep']);
      must(ogpText(f.text).length, 'Напишіть текст постанови.');
      if (f.kind === 'suspend') {
        must(f.person !== a.actor?.id, 'Відсторонити самого себе постановою не можна.');
        must(f.rank !== 'lead' || top, 'Керівний склад відсторонюють лише Генеральний прокурор та його заступники (ст. 21.2 ЗП).');
      }
      if (f.kind === 'immune') must(top, 'Провадження щодо особи з недоторканністю відкривають лише Генеральний прокурор або заступники (ст. 17.1 ЗП).');
    },
    titleOf: (f) => POST_TITLE[f.kind] ?? 'Постанова прокурора',
    body: (f, a) => [ogpIntro(a), 'ПОСТАНОВЛЯЮ:', ...ogpText(f.text)],
  },

  {
    key: 'obv', index: 'ОБВ', group: 'prosecution', title: 'Обвинувальний акт',
    law: 'ст. 41 Закону про державні документи; ст. 7.1 ЗП (затверджує Генеральний прокурор або заступник)', issuers: PROS,
    heading: () => ['Обвинувальний акт'],
    fields: [
      F.sel('court', 'До якого суду', [['first', 'Суд першої інстанції'], ['appeal', 'Апеляційний суд (недоторканні особи, державна зрада)']], { req: true, value: 'first' }),
      OGP_TEXT('після «… прошу суд …:»'),
    ],
    validate: (f) => must(ogpText(f.text).length, 'Напишіть текст обвинувального акта.'),
    approval: (f, a) => (a.has(['gp', 'gp_dep']) ? null : ['gp', 'gp_dep']),
    titleOf: (f) => `Обвинувальний акт до ${f.court === 'appeal' ? 'Апеляційного суду' : 'Суду першої інстанції'}`,
    body: (f, a) => [`${ogpIntro(a)} прошу **${f.court === 'appeal' ? 'апеляційний суд' : 'суд першої інстанції'}**:`, ...ogpText(f.text)],
    effect: 'indictment',
  },

  {
    key: 'prp', index: 'ПРП', group: 'prosecution', title: 'Прокурорський припис',
    law: 'ст. 42 Закону про державні документи; ст. 25.2 ЗП (усунення — 72 год)', issuers: PROS,
    heading: () => ['ПРОКУРОРСЬКИЙ ПРИПИС'],
    tracker: () => 72 * H,
    fields: [
      F.sel('org', 'Організація', ORGS, { req: true, data: true }),
      OGP_TEXT('після «… вимагаю:» — кому, що виявлено, що усунути'),
    ],
    validate: (f) => must(ogpText(f.text).length, 'Напишіть текст припису.'),
    titleOf: (f) => `Прокурорський припис: ${f.org}`,
    body: (f, a) => [ogpIntro(a), 'ВИМАГАЮ:', ...ogpText(f.text)],
  },

  {
    key: 'zap', index: 'ЗАП', group: 'prosecution', title: 'Офіційний запит прокурора',
    law: 'ст. 43 Закону про державні документи; ст. 13.1, 28.1 ЗП', issuers: PROS,
    heading: () => ['ОФІЦІЙНИЙ ЗАПИТ'],
    tracker: (f) => (f.hours ?? 24) * H,
    fields: [
      F.sel('org', 'Організація', ORGS, { req: true, data: true }),
      F.num('hours', 'Строк виконання, годин', { req: true, min: 1, max: 168, value: 24, hint: 'До запиту допишеться: «Запит підлягає обов’язковому виконанню протягом N годин…»' }),
      OGP_TEXT('після «… вимагаю:» — кому і що надати (строк допишеться сам)'),
    ],
    validate: (f) => must(ogpText(f.text).length, 'Напишіть текст запиту.'),
    titleOf: (f) => `Офіційний запит прокурора до ${f.org}`,
    body: (f, a) => [ogpIntro(a), 'ВИМАГАЮ:', ...ogpText(f.text),
      `Запит підлягає обов’язковому виконанню протягом ${hoursText(f.hours ?? 24)} з моменту його оприлюднення.`],
  },

  {
    key: 'post_inspect', index: 'ПОСТ', group: 'prosecution', title: 'Постанова про призначення перевірки',
    law: 'ст. 40.2 Закону про державні документи; ст. 22–24 ЗП (планова — сповіщення за 24 години, позапланова — мотивоване рішення ГП або заступника)',
    issuers: ['gp', 'gp_dep'],
    heading: () => ['ПОСТАНОВА', 'прокурора'],
    fields: [
      F.sel('org', 'Організація, що перевіряється', ORGS, { req: true, data: true }),
      F.sel('kind', 'Вид перевірки', ['Планова', 'Позапланова'], { req: true }),
      F.sel('ground', 'Підстава позапланової перевірки (ст. 24.1)', ['Системні скарги громадян', 'Резонансний злочин чи збройний інцидент', 'Ознаки фальсифікації або зловживання', 'Контроль виконання попереднього припису'], { req: true, data: true, showIf: { k: 'kind', v: 'Позапланова' } }),
      F.datetime('at', 'Дата й час початку', { req: true }),
      F.person('head', 'Голова комісії', { req: true, positions: ['gp', 'gp_dep', 'pros_sr'] }),
      F.text('staff', 'Інші члени комісії'),
      F.checks('subject', 'Предмет перевірки (ст. 22.2)', INSPECT_SUBJECTS, { req: true, data: true }),
      F.area('details', 'Обґрунтування / уточнення'),
    ],
    validate: (f) => {
      if (f.kind === 'Планова') must(f.at >= now() + 24 * H - 5 * 60 * 1000, 'Про планову перевірку повідомляють не пізніше ніж за 24 години (ст. 23.2 ЗП).');
      else must(f.ground, 'Вкажіть підставу позапланової перевірки (ст. 24.1 ЗП).');
    },
    titleOf: (f) => `Про призначення ${f.kind === 'Планова' ? 'планової' : 'позапланової'} перевірки: ${f.org}`,
    body: (f, a) => {
      const planned = f.kind === 'Планова';
      const head = a.db.get('people', f.head);
      return [
        planned
          ? `${a.signerTitle} ${a.signerName}, відповідно до графіка перевірок, затвердженого Генеральним прокурором штату NG,${f.details ? ` ${f.details},` : ''}`
          : `${a.signerTitle} ${a.signerName}, у зв’язку з: ${f.ground ? String(f.ground).toLowerCase() : '……'}${f.details ? ` (${f.details})` : ''},`,
        `керуючись статтею 40.2 ${L.docs} та статтями 22–${planned ? '23' : '24'} ${L.pros},`,
        'ПОСТАНОВИВ:',
        ...numbered([
          `Провести ${planned ? 'планову' : 'позапланову'} перевірку: ${f.org} — ${when(f.at)}.`,
          `Голова комісії — ${head ? `${posTitle(head.position, head)} ${head.name}` : '……'}${f.staff ? `; члени комісії: ${f.staff}` : ''}.`,
          `Предмет перевірки: ${(f.subject ?? []).join('; ')}.`,
          'Керівництву організації забезпечити шикування особового складу, надати приміщення для тестування та повний доступ до реєстрів і документації (ст. 23.3 ЗП).',
          'За результатами скласти Акт прокурорської перевірки (ст. 25.1 ЗП).',
          'Постанова є обов’язковою до негайного виконання всіма правоохоронними органами, посадовими особами та громадянами (ст. 40.1 Закону про державні документи).',
        ]),
      ];
    },
  },

  {
    key: 'act_inspect', index: 'СЛ', group: 'prosecution', title: 'Акт прокурорської перевірки', issuers: ['gp', 'gp_dep', 'pros_sr'], restricted: true,
    law: 'ст. 25.1 ЗП; ст. 38 Закону про державні документи',
    heading: () => ['АКТ ПРОКУРОРСЬКОЇ ПЕРЕВІРКИ'],
    fields: [
      F.sel('org', 'Організація, яку перевірено', ORGS, { req: true, data: true }),
      F.sel('kind', 'Вид перевірки', ['Планова', 'Позапланова'], { req: true }),
      F.text('basisNo', 'Постанова про призначення перевірки — номер', { req: true, hint: 'Напр.: ПОСТ-014' }),
      F.datetime('at', 'Дата й час перевірки', { req: true }),
      F.person('head', 'Голова комісії', { req: true, positions: ['gp', 'gp_dep', 'pros_sr'] }),
      F.text('staff', 'Інші члени комісії'),
      F.checks('subject', 'Предмет перевірки (ст. 22.2)', INSPECT_SUBJECTS, { req: true, data: true }),
      F.area('level', 'Рівень підготовки особового складу', { req: true }),
      F.area('findings', 'Виявлені порушення', { req: true }),
      F.text('prpNo', 'Прокурорський припис — номер (якщо видано)', { hint: 'Напр.: ПРП-005' }),
    ],
    titleOf: (f) => `Акт перевірки: ${f.org}`,
    body: (f, a) => [
      `Цей Акт складено відповідно до статті 25.1 ${L.pros} за результатами ${f.kind === 'Планова' ? 'планової' : 'позапланової'} перевірки ${f.org}, призначеної постановою ${f.basisNo ?? '—'}, проведеної ${when(f.at)}.`,
      `Голова комісії: ${headName(a, f.head)}${f.staff ? `; члени комісії: ${f.staff}` : ''}.`,
      `Предмет перевірки: ${(f.subject ?? []).join('; ')}.`,
      'ВСТАНОВИВ:',
      `Рівень підготовки особового складу: ${f.level}`,
      `Виявлені порушення: ${f.findings}`,
      f.prpNo ? `За результатами перевірки винесено Прокурорський припис ${f.prpNo} (ст. 25.2 ЗП).` : 'Прокурорський припис не виносився.',
    ],
  },

  {
    key: 'ukh', index: 'УХВ', group: 'court', title: 'Ухвала суду',
    law: 'ст. 46 Закону про державні документи; ст. 16, 22 ЗС (4 частини, оприлюднення ≤ 12 год)', issuers: JUDGES, publishWithin: 12 * H,
    heading: () => ['УХВАЛА', 'ІМЕНЕМ ШТАТУ NG'],
    fields: [
      F.sel('kind', 'Вид ухвали', [
        ['open', 'Відкриття провадження та призначення засідання'], ['nomotion', 'Залишення без руху (48 год на усунення)'],
        ['refuse', 'Відмова у відкритті провадження'], ['grant', 'Задоволення клопотання'], ['deny', 'Відхилення клопотання'],
        ['measure', 'Обрання запобіжного заходу'], ['recusal', 'Відвід / самовідвід судді'], ['close', 'Закриття провадження'],
        ['judge_suspend', 'Відсторонення судді першої інстанції (лише Апеляційний суд)'],
        ['composition', 'Визначення складу учасників судового засідання'],
        ['postpone', 'Перенесення (відкладення) судового засідання'],
        ['license_annul', 'За поданням про примусове анулювання ліцензії адвоката'],
      ], { req: true }),
      F.case('case', 'Справа', { req: true, optionalIf: (out) => out.kind === 'license_annul', optionalWhen: LICENSE, hint: 'Для подання про анулювання ліцензії справа не обов’язкова' }),
      F.person('submitter', 'Хто подав подання', { req: true, positions: SUBMITTERS, showIf: LICENSE, hint: 'Мін’юст, Голова КА, прокурор тощо' }),
      F.citizen('lawyer', 'Адвокат: ім’я, прізвище, паспорт', { req: true, showIf: LICENSE }),
      F.text('licenseNo', 'Номер ліцензії (якщо відомий)', { showIf: LICENSE }),
      F.sel('licenseGround', 'Підстава анулювання (ст. 10.2 Закону про адвокатуру)', LICENSE_GROUNDS, { req: true, data: true, showIf: LICENSE }),
      F.sel('postponeGround', 'Підстава перенесення', POSTPONE_GROUNDS, { req: true, showIf: POSTPONE }),
      F.checks('absent', 'Кого з учасників немає (можна кілька)', ABSENT.map((x) => [x[0], x[1]]), { req: true, showIf: { k: 'postponeGround', v: 'composition' } }),
      F.text('movant', 'Хто подав клопотання', { showIf: { k: 'postponeGround', v: 'motion' }, hint: 'Напр.: адвокатом Іваном Петренком' }),
      F.datetime('hearingAt', 'Дата й час засідання', { req: true, showIf: { k: 'kind', v: ['open', 'postpone'] } }),
      F.text('place', 'Місце', { req: true, value: 'Зала судових засідань, Капітолій', showIf: { k: 'kind', v: ['open', 'postpone'] } }),
      F.area('reason', 'Обставини (за потреби)', { showIf: POSTPONE, rows: 3, hint: 'Що саме сталося — додасться до описової частини' }),
      F.area('defects', 'Недоліки, які слід усунути', { req: true, showIf: { k: 'kind', v: 'nomotion' } }),
      F.sel('refuseGround', 'Підстава відмови', [
        'Відсутній предмет спору або справа непідвідомча суду', 'Справа непідсудна цьому суду', 'Є рішення, що набрало законної сили, між тими самими сторонами',
        'Пропущено строк звернення без клопотання про поновлення', 'Недоліки не усунуто протягом 48 годин', 'Не підтверджено повноваження представника',
      ], { req: true, showIf: { k: 'kind', v: 'refuse' } }),
      F.person('judgePerson', 'Суддя, якого відсторонено', { req: true, positions: ['judge'], showIf: { k: 'kind', v: 'judge_suspend' } }),
      F.num('hours', 'Строк відсторонення, годин (до 72)', { min: 1, max: 72, value: 72, showIf: { k: 'kind', v: 'judge_suspend' } }),
      F.person('secretary', 'Судовий секретар або судовий пристав (УДО)', { positions: SEC_OR_BAILIFF, showIf: COMPOSITION, hint: 'Немає судових секретарів — оберіть співробітника УДО, призначеного приставом' }),
      F.text('prosecution', 'Сторона обвинувачення / позивач', { showIf: COMPOSITION, hint: 'Порожньо — зі справи (прокурор або позивач)' }),
      F.list('defense', 'Сторона захисту / відповідач (порожньо — обвинувачені або відповідач зі справи)', [
        F.text('name', 'Ім’я та прізвище', { req: true }),
        F.text('passport', 'Номер паспорта'),
        F.sel('role', 'Статус', ['Обвинувачений', 'Підсудний', 'Відповідач', 'Захисник (адвокат)', 'Законний представник']),
      ], { showIf: COMPOSITION, maxRows: 12 }),
      F.area('others', 'Інші учасники: потерпілі, свідки, експерти', { showIf: COMPOSITION, rows: 3, hint: 'Кожен з нового рядка: «Ім’я — свідок»' }),
      F.bool('closed', 'Заборонити присутність у залі стороннім особам (закрите засідання)', { showIf: COMPOSITION }),
      F.sel('closedGround', 'Підстава закритого засідання (ст. 2.2 ЗС)', ['Справа містить державну таємницю', 'Захист безпеки потерпілих і свідків'], { req: true, showIf: { k: 'closed', v: true } }),
      F.checks('guard', 'Безпека, режим засідання та охорона зали (можна кілька)', GUARDS.map((g) => [g.v, g.l]), { showIf: COMPOSITION, value: ['udo'] }),
      F.area('descr', 'Описова частина', { req: true, showIf: NOT_COMPOSITION }),
      F.area('motive', 'Мотивувальна частина', { req: true, showIf: NOT_COMPOSITION }),
      F.area('extra', 'Резолютивна частина — додаткові пункти'),
    ],
    validate: (f, a) => {
      const c = a.db.get('cases', f.case);
      if (f.kind === 'license_annul') {
        must(f.submitter !== a.actor?.id, 'Подання вносить інша посадова особа, а не суддя.');
        if (c) mustRule(a, c, 'Ухвалу виносить');
        return;
      }
      if (f.kind === 'open') {
        must(f.hearingAt, 'Вкажіть дату й час засідання.');
        const urgent = ['criminal', 'warrant'].includes(c.kind);
        must(urgent || f.hearingAt >= now() + 24 * H - 5 * 60 * 1000, 'Сторони повідомляються не пізніше ніж за 24 години до засідання (ст. 17.2 ЗС).');
      }
      if (f.kind === 'postpone') {
        must(c && !['refused', 'returned', 'decided', 'in_force', 'appealed', 'granted', 'denied', 'closed'].includes(c.status), 'Провадження у справі завершено — переносити нема чого.');
        if (f.postponeGround === 'composition') must((f.absent ?? []).length, 'Позначте, кого з учасників немає.');
        if (f.postponeGround === 'other') must(f.reason, 'Опишіть обставини перенесення.');
        must(f.hearingAt, 'Вкажіть нову дату й час засідання.');
        const urgent = ['criminal', 'warrant'].includes(c.kind);
        must(f.hearingAt > now(), 'Нове засідання — лише на майбутній час.');
        must(urgent || f.hearingAt >= now() + 24 * H - 5 * 60 * 1000, 'Про нове засідання сторони повідомляються не пізніше ніж за 24 години до його початку (ст. 17.2 ЗС).');
      }
      if (f.kind === 'composition' && f.secretary) must(SEC_OR_BAILIFF.includes(a.db.get('people', f.secretary)?.position), 'Оберіть судового секретаря або співробітника УДО (судового пристава).');
      if (f.kind === 'composition' && f.closed) must(f.closedGround, 'Закрите засідання допускається лише у справах з державною таємницею або для захисту безпеки потерпілих і свідків (ст. 2.2 ЗС) — оберіть підставу.');
      if (f.kind === 'judge_suspend') must(f.judgePerson !== a.actor?.id, 'Відсторонити самого себе ухвалою не можна.');
      if (f.kind === 'judge_suspend') must(a.has(['judge_appeal']) && f.judgePerson,'Відсторонення судді — виключно ухвала Апеляційного суду (ст. 11.2 ЗС).');
      mustRule(a, c, 'Ухвалу виносить');
    },
    titleOf: (f, a) => {
      const c = a.db.get('cases', f.case);
      if (f.kind === 'license_annul') return `Про примусове анулювання ліцензії адвоката ${f.lawyer?.name ?? ''}${c ? ` — справа ${caseNo(a, c)}` : ''}`;
      return `${a.optLabel('kind', f.kind)} — справа ${caseNo(a, c)}`;
    },
    body: (f, a) => {
      const c = a.db.get('cases', f.case);
      if (f.kind === 'composition') return compositionBody(f, a, c);
      if (f.kind === 'postpone') return postponeBody(f, a, c);
      if (f.kind === 'license_annul') {
        const sub = a.db.get('people', f.submitter);
 const licTxt = f.licenseNo ? ` (ліцензія № ${f.licenseNo})` : '';
        return [
          `${day(now())} ${courtName(a.signerPos)} у складі головуючого судді ${a.signerName}, розглянувши${c ? ` у справі № ${caseNo(a, c)} «${c.title}»` : ''} подання ${sub ? `${posTitleGen(sub.position, sub)} ${sub.name}` : '—'} про примусове анулювання ліцензії приватного адвоката ${who(f.lawyer)}${licTxt},`,
          'ВСТАНОВИВ:', f.descr,
          'МОТИВИ:', f.motive,
          `Керуючись статтями 10.2, 10.3, 27.3 ${L.adv}, статтями 16, 22 ${L.court},`,
          'УХВАЛИВ:',
          ...numbered([
            `Подання задовольнити. Анулювати ліцензію на здійснення приватної адвокатської діяльності ${who(f.lawyer)}${licTxt}. Підстава: ${String(f.licenseGround ?? '').toLowerCase()} (ст. 10.2 ${L.adv}).`,
            `Міністерству юстиції штату NG негайно вилучити посвідчення адвоката та виключити ${f.lawyer?.name ?? ''} з Реєстру приватних адвокатів не пізніше ніж протягом 12 годин (ст. 10.3 ${L.adv}).`,
            ...lines(f.extra), appealClause(a, c, 'ukh'),
          ]),
        ];
      }
      const res = {
        open: `Відкрити провадження у справі № ${caseNo(a, c)} та призначити судове засідання на ${when(f.hearingAt)}, місце: ${f.place}. Судовому секретарю повідомити учасників справи.`,
        nomotion: `Залишити ${c.title.toLowerCase()} без руху. Надати 48 годин для усунення недоліків: ${f.defects}. У разі неусунення заява вважається неподаною та повертається.`,
        refuse: `Відмовити у відкритті провадження. Підстава: ${f.refuseGround?.toLowerCase()}.`,
        grant: 'Клопотання задовольнити.',
        deny: 'Клопотання відхилити.',
        measure: 'Обрати запобіжний захід згідно з мотивувальною частиною.',
        recusal: 'Задовольнити відвід (самовідвід); справу передати на повторний розподіл.',
        close: `Провадження у справі № ${caseNo(a, c)} закрити.`,
        judge_suspend: `Відсторонити суддю першої інстанції ${a.db.get('people', f.judgePerson)?.name ?? ''} від здійснення правосуддя строком на ${f.hours ?? 72} год.`,
      };
      return [
        `${day(now())} ${courtName(a.signerPos)} у складі головуючого судді ${a.signerName}, розглянувши матеріали справи № ${caseNo(a, c)} «${c.title}» за участю ${parties(a, c)},`,
        'ВСТАНОВИВ:', f.descr,
        'МОТИВИ:', f.motive,
        `Керуючись статтями 16, 22 ${L.court},`,
        'УХВАЛИВ:',
        ...numbered([res[f.kind], ...lines(f.extra), appealClause(a, c, 'ukh')]),
      ];
    },
    effect: 'ruling',
  },

  {
    key: 'vyr', index: 'ВИР', group: 'court', title: 'Вирок суду',
    law: 'ст. 45 Закону про державні документи; ст. 21–22 ЗС', issuers: JUDGES, publishWithin: 12 * H,
    heading: () => ['ВИРОК', 'ІМЕНЕМ ШТАТУ NG'],
    fields: [
      F.case('case', 'Справа', { req: true }),
      F.citizen('defendant', 'Підсудний', { req: true }),
      F.text('articles', 'Статті КК', { req: true }),
      F.sel('verdict', 'Висновок суду', [['guilty', 'Визнати винуватим'], ['acquit', 'Виправдати']], { req: true }),
      F.text('punishment', 'Міра покарання', { req: true, showIf: { k: 'verdict', v: 'guilty' }, hint: 'Позбавлення волі строком … років / штраф $… (максимум 6 років = 60 хв; до 9 років = 90 хв — лише за особливо тяжкий або 2+ тяжких, ст. 12, 51 КК)' }),
      F.bool('heavy', 'Особливо тяжкий злочин або сукупність двох і більше тяжких (дозволяє понад 6 до 9 років, ст. 51 КК)', { showIf: { k: 'verdict', v: 'guilty' } }),
      F.sel('defense', 'Захист підсудного (ст. 18.2 ЗС)', [['lawyer', 'У засіданні брав участь захисник (адвокат)'], ['refused', 'Письмова особиста відмова підсудного від захисника, зафіксована в протоколі']], { req: true }),
      F.text('defender', 'Захисник (адвокат) — ім’я', { req: true, showIf: { k: 'defense', v: 'lawyer' } }),
      F.bool('dbr', 'Досудове розслідування здійснювало ДБР (ст. 18.1 ЗС)'),
      F.text('dbrRep', 'Представник ДБР у засіданні — посада, ім’я', { req: true, showIf: { k: 'dbr', v: [true] } }),
      F.area('dbrPosition', 'Позиція представника ДБР', { req: true, showIf: { k: 'dbr', v: [true] } }),
      F.area('descr', 'Описова частина', { req: true }),
      F.area('motive', 'Мотивувальна частина (докази, правова оцінка)', { req: true }),
      F.area('extra', 'Резолютивна частина — додаткові пункти'),
    ],
    validate: (f, a) => {
      if (f.verdict === 'guilty') {
        must(f.punishment, 'Вкажіть міру покарання.');
        const years = Math.max(0, ...[...String(f.punishment).matchAll(/(\d+)\s*(?:рок|рік|р\.)/giu)].map((m) => Number(m[1])));
        must(years <= 9, 'Позбавлення волі — не більше 9 років (90 хв), ст. 51 КК.');
        must(years <= 6 || f.heavy, 'Понад 6 років (60 хв) — лише за особливо тяжкий злочин або сукупність двох і більше тяжких (ст. 51 КК). Позначте це або зменште строк.');
      }
      must(f.defense === 'refused' || String(f.defender ?? '').trim(), 'Вкажіть захисника: розгляд кримінальної справи по суті без адвоката заборонено (ст. 18.2 Закону про судоустрій). Без захисника — лише за письмової відмови підсудного, зафіксованої в протоколі.');
      if (f.dbr) must(String(f.dbrRep ?? '').trim() && String(f.dbrPosition ?? '').trim(), 'У справі, розслідуваній ДБР, вкажіть представника ДБР і його позицію (ст. 18.1 Закону про судоустрій).');
      const c = a.db.get('cases', f.case);
      mustRule(a, c, 'Вирок ухвалює');
    },
    titleOf: (f) => `Вирок у справі щодо ${f.defendant.name}`,
    body: (f, a) => {
      const c = a.db.get('cases', f.case);
      return [
        `${day(now())} ${courtName(a.signerPos)} у складі головуючого судді ${a.signerName}, розглянувши у відкритому судовому засіданні кримінальне провадження № ${caseNo(a, c)} щодо ${who(f.defendant)}, обвинуваченого за ${f.articles},`,
        f.defense === 'refused' ? 'Підсудний письмово відмовився від правничої допомоги; відмову зафіксовано в протоколі судового засідання (ст. 18.2 Закону про судоустрій).' : `За участю захисника — адвоката ${f.defender}.`,
        f.dbr ? `За участю представника Державного бюро розслідувань — ${f.dbrRep}.` : null,
        'ВСТАНОВИВ:', f.descr,
        'МОТИВИ:', f.motive,
        f.dbr ? `Позиція представника ДБР: ${f.dbrPosition}` : null,
        `Керуючись статтями 21, 22 ${L.court},`,
        'УХВАЛИВ:',
        ...numbered([
          f.verdict === 'guilty' ? `Визнати ${f.defendant.name} винуватим у вчиненні правопорушень за ${f.articles} та призначити покарання: ${f.punishment}.` : `${f.defendant.name} виправдати за відсутністю складу правопорушення.`,
          ...lines(f.extra),
          appealClause(a, c, 'vyr'),
        ]),
      ];
    },
    effect: 'decision',
  },

  {
    key: 'sud_rehab', index: 'СУД', group: 'court', title: 'Постанова про юридичну реабілітацію (зняття судимості)',
    law: 'ст. 8-1 Закону про судоустрій (судовий збір; постанова «СУД» з доказом сплати)', issuers: JUDGES, publishWithin: 12 * H,
    heading: () => ['ПОСТАНОВА', 'ІМЕНЕМ ШТАТУ NG'],
    fields: [
      F.citizen('person', 'Заявник (засуджений)', { req: true }),
      F.list('articles', 'Судимості, що знімаються (кожна стаття — окремо)', [
        F.text('article', 'Стаття КК', { req: true }),
        F.sel('gravity', 'Тяжкість', [['minor', 'Невеликої або середньої тяжкості (до 4 років) — $10 000'], ['grave', 'Тяжкий (до 6 років) — $15 000'], ['extreme', 'Особливо тяжкий (до 9 років) — $20 000']], { req: true }),
      ], { req: true }),
      F.sel('served', 'Підстава (ст. 8-1.1)', [['served', 'Основне покарання відбуто'], ['pardoned', 'Звільнений від покарання актом помилування']], { req: true }),
      F.text('pardonDoc', 'Указ про помилування (номер)', { showIf: { k: 'served', v: 'pardoned' }, hint: 'УКЗ-…' }),
      F.bool('fines', 'Призначені штрафи сплачено (ст. 8-1.1)', { req: true }),
      F.bool('paid', 'Судовий збір сплачено в повному розмірі (ст. 8-1.3)', { req: true }),
      F.bool('absent', 'Суддя Апеляційного суду відсутній понад 48 годин або посада вакантна (лише для судді першої інстанції)'),
      F.bool('gpConsent', 'Погоджено з Генеральним прокурором (лише для судді першої інстанції)'),
    ],
    fee: (f) => (f.articles ?? []).reduce((s, r) => s + ({ minor: 10000, grave: 15000, extreme: 20000 }[r.gravity] ?? 0), 0),
    validate: (f, a) => {
      must(f.fines && f.paid, 'Реабілітація — після сплати призначених штрафів і судового збору (ст. 8-1.1, 8-1.3).');
      if (!a.has(['judge_appeal'])) {
        must(f.absent && f.gpConsent, 'Суддя першої інстанції знімає судимість лише за відсутності судді Апеляційного суду понад 48 годин (або вакантної посади) і за погодженням з Генеральним прокурором (ст. 8-1.2).');
      }
    },
    titleOf: (f) => `Про юридичну реабілітацію ${f.person.name}`,
    body: (f, a) => {
      const fee = a.def.fee(f);
      const first = a.signerPos !== 'judge_appeal';
      const basis = f.served === 'pardoned' ? `звільнений від покарання актом помилування${f.pardonDoc ? ` (Указ ${f.pardonDoc})` : ''}` : 'основне покарання відбув';
      return [
        `${day(now())} ${courtName(a.signerPos)} в особі судді ${a.signerName}${first ? ' (за відсутності судді Апеляційного суду, за погодженням з Генеральним прокурором штату NG)' : ''}, розглянувши заяву ${who(f.person)} про юридичну реабілітацію,`,
        'ВСТАНОВИВ:',
        `Заявник ${basis}, призначені штрафи сплатив; судовий збір ${money(fee)} сплачено.`,
        `Керуючись статтею 8-1 ${L.court},`,
        'ПОСТАНОВИВ:',
        ...numbered([
          `Достроково погасити та зняти з ${who(f.person)} судимість за ${f.articles.map((r) => r.article).join(', ')}.`,
          'Анулювати запис про судимість у базі даних правопорядку (ст. 8-1.5).',
          'Громадянина відновлено в цивільних і трудових правах, зокрема на отримання ліцензії на зброю та вступ на державну службу (ст. 8-1.1).',
          `Судовий збір ${money(fee)}: ${money(fee * 0.8)} — до державної казни штату NG, ${money(fee * 0.2)} — судді, який розглянув заяву, як службова винагорода (ст. 8-1.4).`,
          'Постанова набирає законної сили з моменту оприлюднення на Державному порталі штату NG.',
        ]),
      ];
    },
  },

  {
    key: 'sud', index: 'СУД', group: 'court', title: 'Постанова / рішення суду, судовий наказ',
    law: 'ст. 47–48 Закону про державні документи; ст. 8, 21 ЗС', issuers: JUDGES, publishWithin: 12 * H,
    heading: () => ['РІШЕННЯ', 'ІМЕНЕМ ШТАТУ NG'],
    fields: [
      F.case('case', 'Справа', { req: true }),
      F.sel('kind', 'Вид', [
        ['admin', 'Постанова у справі про адміністративне правопорушення'], ['civil', 'Рішення у цивільній справі'],
        ['labor', 'Рішення у трудовому спорі (поновлення на роботі)'], ['order', 'Судовий наказ (спрощене провадження)'],
        ['const', 'Рішення конституційного контролю (Апеляційний суд)'],
      ], { req: true }),
      F.sel('decision', 'Рішення', [['yes', 'Задовольнити'], ['part', 'Задовольнити частково'], ['no', 'Відмовити']], { req: true }),
      F.area('descr', 'Описова частина', { req: true }),
      F.area('motive', 'Мотивувальна частина', { req: true }),
      F.area('extra', 'Резолютивна частина — що саме постановлено'),
    ],
    validate: (f, a) => {
      if (f.kind === 'const') must(a.has(['judge_appeal']), 'Конституційний контроль здійснює суддя Апеляційного суду (ст. 8 ЗС).');
      const c = a.db.get('cases', f.case);
      mustRule(a, c, 'Рішення ухвалює');
    },
    titleOf: (f, a) => `${a.optLabel('kind', f.kind)} — справа ${caseNo(a, a.db.get('cases', f.case))}`,
    body: (f, a) => {
      const c = a.db.get('cases', f.case);
      const dec = { yes: 'Вимоги задовольнити.', part: 'Вимоги задовольнити частково.', no: 'У задоволенні вимог відмовити.' }[f.decision];
      return [
        `${day(now())} ${courtName(a.signerPos)} у складі головуючого судді ${a.signerName}, розглянувши справу № ${caseNo(a, c)} «${c.title}» за участю ${parties(a, c)},`,
        'ВСТАНОВИВ:', f.descr,
        'МОТИВИ:', f.motive,
        `Керуючись ${L.court},`,
        'ВИРІШИВ:',
        ...numbered([dec, ...lines(f.extra), f.kind === 'labor' ? 'Рішення про поновлення на роботі виконується протягом 24 годин з моменту пред’явлення (ст. 27.4 ЗС).' : appealClause(a, c, 'sud')]),
      ];
    },
    effect: 'decision',
  },

  {
    key: 'ord', index: 'ОРД', sub: (f) => f.kind?.replace(/^ОРД-/, '') || null, group: 'court', title: 'Судовий ордер',
    law: 'ст. 49–52 Закону про державні документи; ст. 28–30 ПК', issuers: JUDGES, restricted: true,
    heading: (f) => ['СУДОВИЙ ОРДЕР', f.kind || ''],
    fields: [
      F.sel('kind', 'Вид ордера', [
        ['ОРД-АРЕШТ', 'ОРД-АРЕШТ — затримання та взяття під варту'], ['ОРД-ОБШУК', 'ОРД-ОБШУК — обшук приміщень, володінь'],
        ['ОРД-ОБШУК-ТЗ', 'ОРД-ОБШУК-ТЗ — обшук транспортного засобу'], ['ОРД-ВИЛУЧЕННЯ', 'ОРД-ВИЛУЧЕННЯ — вилучення предметів, документів'],
        ['ОРД-БЛОКУВАННЯ', 'ОРД-БЛОКУВАННЯ — арешт коштів, блокування рахунків (3–7 діб)'], ['ОРД-ІМУНІТЕТ', 'ОРД-ІМУНІТЕТ — призупинення недоторканності (Апеляційний суд)'],
      ], { req: true }),
      F.case('case', 'Справа (клопотання про ордер)'),
      F.text('basis', 'Підстава — номер справи або кейс-файлу', { req: true }),
      F.text('motionBy', 'Клопотання подав', { req: true, hint: 'Посада, ім’я; для ІМУНІТЕТ — Генпрокурор або заступник' }),
      F.citizen('target', 'Особа', { req: true }),
      F.text('object', 'Об’єкт (адреса, транспорт, рахунок)'),
      F.datetime('until', 'Строк дії — до', { req: true }),
      F.area('scope', 'Межі дозволених дій', { req: true }),
      F.bool('secret', 'Гриф державної таємниці (негласне розслідування) — не оприлюднюється', { showIf: { k: 'kind', v: ['ОРД-АРЕШТ', 'ОРД-ІМУНІТЕТ', 'ОРД-БЛОКУВАННЯ'] } }),
      F.bool('unknown', 'Особу на момент авторизації не встановлено — вручення відкладається до встановлення', { showIf: { k: 'kind', v: ['ОРД-АРЕШТ', 'ОРД-ІМУНІТЕТ', 'ОРД-БЛОКУВАННЯ'] } }),
    ],
    publicIf: (f) => ['ОРД-АРЕШТ', 'ОРД-ІМУНІТЕТ', 'ОРД-БЛОКУВАННЯ'].includes(f.kind) && !f.secret,
    validate: (f, a) => {
      must(f.until > now(), 'Строк дії ордера має бути в майбутньому.');
      if (f.kind === 'ОРД-ІМУНІТЕТ') must(a.has(['judge_appeal']), 'Ордер «ОРД-ІМУНІТЕТ» авторизує виключно суддя Апеляційного суду (ст. 51.1).');
      if (f.kind === 'ОРД-БЛОКУВАННЯ') {
        const days = (f.until - now()) / D;
        must(days >= 2.9 && days <= 7.05, 'Ордер «ОРД-БЛОКУВАННЯ» видається на строк від 3 до 7 діб (ст. 22.1 ПК).');
      }
      if (['ОРД-ОБШУК', 'ОРД-ОБШУК-ТЗ', 'ОРД-ВИЛУЧЕННЯ', 'ОРД-БЛОКУВАННЯ'].includes(f.kind)) must(f.object, 'Вкажіть об’єкт, щодо якого діє ордер (ст. 52.1).');
    },
    titleOf: (f) => `${f.kind}: ${f.target.name}`,
    body: (f, a) => [
      `${courtName(a.signerPos)}, суддя ${a.signerName}, розглянувши мотивоване клопотання (${f.motionBy}) у справі ${f.basis},`,
      'АВТОРИЗУЄ:',
      `${f.kind} щодо ${who(f.target)}${f.object ? `; об’єкт: ${f.object}` : ''}.`,
      `Межі дозволених дій: ${f.scope}`,
      `Строк дії: до ${when(f.until)}.`,
      ['ОРД-АРЕШТ', 'ОРД-ІМУНІТЕТ', 'ОРД-БЛОКУВАННЯ'].includes(f.kind) && !f.secret
        ? `Ордер підлягає оприлюдненню та врученню копії особі, щодо якої його видано, не пізніше 2 годин з моменту авторизації${f.unknown ? ' (особу не встановлено — вручення після встановлення особи)' : ''} (ст. 23.2 Закону про судоустрій).` : null,
      'Ордер без обов’язкових реквізитів або виданий неуповноваженою особою є недійсним і виконанню не підлягає (ст. 52.2 Закону про державні документи).',
    ],
    effect: 'warrant',
  },

  {
    key: 'raport', index: 'СЛ', group: 'service', title: 'Рапорт / доповідна записка',
    law: 'ст. 38 Закону про державні документи (службові рапорти, доповідні записки)', issuers: 'any', restricted: true,
    heading: (f) => [f.kind === 'note' ? 'ДОПОВІДНА ЗАПИСКА' : 'РАПОРТ'],
    fields: [
      F.sel('kind', 'Вид', [['raport', 'Рапорт'], ['note', 'Доповідна записка'], ['handover', 'Рапорт про передачу затриманого (УДО)']], { req: true }),
      F.person('to', 'Кому', { req: true }),
      F.text('subject', 'Тема', { req: true }),
      F.area('text', 'Зміст', { req: true }),
    ],
    titleOf: (f) => f.subject,
    body: (f, a) => [`${posTitle(a.p(f.to).position, a.p(f.to))} ${a.p(f.to).name}.`, f.text, f.kind === 'handover' ? 'Затриманого передано разом із відеозаписом (зберігається 48 годин, ст. 13.3.4 Статуту ДВВ).' : ''].filter(Boolean),
  },

  {
    key: 'doruch', index: 'ДО', group: 'service', title: 'Службове доручення',
    law: 'ст. 54 Закону про державні документи (індекс «ДО»)', issuers: LEADERS, restricted: true,
    heading: () => ['СЛУЖБОВЕ ДОРУЧЕННЯ'],
    tracker: (f) => Math.max(H, (f.deadline ?? now() + D) - now()),
    fields: [F.person('to', 'Виконавець', { req: true }), F.area('task', 'Доручення', { req: true }), F.datetime('deadline', 'Строк виконання', { req: true })],
    validate: (f) => must(f.deadline > now(), 'Строк виконання має бути в майбутньому.'),
    titleOf: (f, a) => `Доручення для ${a.p(f.to).name}`,
    body: (f, a) => [`${posTitle(a.p(f.to).position, a.p(f.to))} ${a.p(f.to).name}.`, 'ДОРУЧАЮ:', ...points(f.task), `Строк виконання — до ${when(f.deadline)}. Про виконання доповісти.`],
  },

  // Акт про анулювання: створюється кнопкою «Анулювати» в журналі
  {
    key: 'act', index: 'НАК', indexOf: (f) => f.act, groupOf: (f) => ({ ПОСТ: 'prosecution', СУД: 'court' }[f.act] ?? 'executive'), group: 'executive', title: 'Акт про анулювання', hidden: true, issuers: 'system',
    law: 'ст. 60 Закону про державні документи',
    heading: (f, a) => ({ УКЗ: DECREE, РОЗ: ['РОЗПОРЯДЖЕННЯ', GENITIVE[a.signerPos] ?? ''], ПОСТ: ['ПОСТАНОВА', 'прокурора'], СУД: ['РІШЕННЯ', 'ІМЕНЕМ ШТАТУ NG'] }[f.act] ?? ['НАКАЗ']),
    fields: [],
    titleOf: (f) => f.title,
    body: (f, a) => actBody(f.act, f.preamble, f.points, a),
  },
];

TYPES.unshift(...GOVERNMENT, ...PERSONNEL);

const FREE_KINDS = {
  УКЗ: ['УКАЗ', 'executive'], РОЗ: ['РОЗПОРЯДЖЕННЯ', 'executive'], НАК: ['НАКАЗ', 'executive'],
  ПОСТ: ['ПОСТАНОВА', 'prosecution'], ОБВ: ['ОБВИНУВАЛЬНИЙ АКТ', 'prosecution'], ПРП: ['ПРОКУРОРСЬКИЙ ПРИПИС', 'prosecution'], ЗАП: ['ОФІЦІЙНИЙ ЗАПИТ', 'prosecution'],
  УХВ: ['УХВАЛА', 'court'], ВИР: ['ВИРОК', 'court'], СУД: ['РІШЕННЯ', 'court'], ОРД: ['ОРДЕР', 'court'],
  СЛ: ['СЛУЖБОВА ЗАПИСКА', 'service'], ДО: ['СЛУЖБОВЕ ДОРУЧЕННЯ', 'service'],
};
// Кадрові акти й рішення за реєстрами самі по собі права на чистий бланк не дають
const FREE_SOURCES = TYPES.filter((t) => !t.hidden && t.key !== 'act_inspect' && !['hr', 'registry'].includes(t.group) && Array.isArray(t.issuers) && FREE_KINDS[t.index]);
/** Індекси, які вправі видавати людина з повноваженнями eff. */
const freeKinds = (eff) => [...new Set(FREE_SOURCES.filter((t) => t.issuers.some((k) => eff.has(k))).map((t) => t.index))];
TYPES.push({
  key: 'free', index: 'НАК', catIndex: 'Будь-який', indexOf: (f) => f.kind || 'НАК', groupOf: (f) => FREE_KINDS[f.kind]?.[1] ?? 'executive', group: 'free',
  title: 'Чистий бланк — довільний документ',
  law: 'ст. 5, 52, 54 Закону про державні документи: реквізити бланка незмінні; вид документа, назву й текст пише автор',
  issuers: [...new Set(FREE_SOURCES.flatMap((t) => t.issuers))],
  heading: (f) => [f.head1 || FREE_KINDS[f.kind]?.[0] || 'НАКАЗ', f.head2],
  fields: [
    F.sel('kind', 'Вид документа (індекс реєстраційного номера)', Object.entries(FREE_KINDS).map(([k, [h]]) => [k, `${k} — ${h.toLowerCase()}`]), { req: true, allow: (eff) => freeKinds(eff), hint: 'Лише ті види, які ви вправі видавати за посадою' }),
    F.text('head1', 'Шапка: назва документа', { max: 80, hint: 'Порожньо — за видом (НАКАЗ, УХВАЛА, ПОСТАНОВА…). Можна вписати свою.' }),
    F.text('head2', 'Шапка: другий рядок (необов’язково)', { max: 120, hint: 'Напр.: ІМЕНЕМ ШТАТУ NG' }),
    F.text('title', 'Назва документа', { req: true, hint: 'Про … — так документ видно в журналі' }),
    F.area('text', 'Текст документа', { req: true, rows: 18, hint: 'Пишете все самі. Кожен рядок — окремий абзац; рядок, що починається з «- », — нумерований пункт. Жирний — **так**.' }),
  ],
  validate: (f, a) => {
    must(freeKinds(a.eff).includes(f.kind), `Документ з індексом ${f.kind} ви не вправі видавати за посадою.`);
  },
  titleOf: (f) => f.title,
  body: (f) => ogpText(f.text),
});

const BY_KEY = Object.fromEntries(TYPES.map((t) => [t.key, t]));
const GROUPS = { prosecution: 'Прокуратура', court: 'Суд', executive: 'Укази, розпорядження, накази', cabinet: 'Кабінет Міністрів', hr: 'Кадрові акти', registry: 'Реєстри та майно', service: 'Службові документи', free: 'Чистий бланк' };

module.exports = { TYPES, BY_KEY, GROUPS, courtName, ORGS, PROS, JUDGES };
