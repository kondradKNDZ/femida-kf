// Посади штату: назви у називному та родовому відмінках, підрозділи для шапки й печатки
const P = (title, dept, level) => ({ title, dept, level });
const POS = {
  pm: P("Прем'єр-міністр штату NG", 'km', 100),
  vpm: P("Віцепрем'єр-міністр штату NG", 'km', 95),
  kau: P('Керівник Апарату Уряду', 'km', 90),
  min_mvs: { ...P('Міністр внутрішніх справ', 'km', 85), ministry: 'mvs' },
  min_mo: { ...P('Міністр оборони', 'km', 85), ministry: 'mo' },
  min_mju: { ...P('Міністр юстиції', 'km', 85), ministry: 'mju' },
  min_mf: { ...P('Міністр фінансів', 'km', 85), ministry: 'mf' },
  min_moz: { ...P("Міністр охорони здоров'я", 'km', 85), ministry: 'moz' },
  min_mip: { ...P('Міністр інформаційної політики', 'km', 85), ministry: 'mip' },
  npu_head: P('Голова Національної поліції (перший заступник Міністра внутрішніх справ)', 'km', 80),
  dep_min: P('Заступник Міністра', 'km', 70),
  sec_officer: P('Співробітник Секретаріату', 'sec', 30),
  gp: P('Генеральний прокурор штату NG', 'ogp', 90),
  gp_dep: P('Заступник Генерального прокурора', 'ogp', 80),
  pros_sr: P('Старший прокурор', 'ogp', 60),
  pros: P('Прокурор', 'ogp', 50),
  judge_appeal: P('Суддя Апеляційного суду', 'court', 90),
  judge: P('Суддя першої інстанції', 'court', 80),
  court_sec: P('Судовий секретар', 'court', 40),
  ka_head: P('Голова Колегії Адвокатів', 'ka', 80),
  ka_dep: P('Заступник голови Колегії Адвокатів', 'ka', 70),
  lawyer_sr: P('Старший адвокат', 'ka', 60),
  lawyer: P('Адвокат', 'ka', 50),
  udo_head: P('Керівник УДО', 'udo', 80),
  udo_dep: P('Заступник керівника УДО', 'udo', 70),
  udo_off_sr: P('Старший офіцер УДО', 'udo', 60),
  udo_off: P('Офіцер УДО', 'udo', 50),
  udo_agent_sr: P('Старший агент УДО', 'udo', 40),
  udo_agent: P('Агент УДО', 'udo', 30),
  trainee: P('Стажер', 'academy', 10),
  trainee_pros: P('Стажер прокуратури', 'ogp', 10),
  trainee_ka: P('Стажер адвокатури', 'ka', 10),
  instructor: P('Інструктор Академії', 'academy', 20),
};

const GEN = {
  pm: "Прем'єр-міністра штату NG", vpm: "Віцепрем'єр-міністра штату NG", kau: 'Керівника Апарату Уряду',
  min_mvs: 'Міністра внутрішніх справ', min_mo: 'Міністра оборони', min_mju: 'Міністра юстиції', min_mf: 'Міністра фінансів',
  min_moz: "Міністра охорони здоров'я", min_mip: 'Міністра інформаційної політики',
  npu_head: 'Голови Національної поліції (першого заступника Міністра внутрішніх справ)', dep_min: 'Заступника Міністра',
  sec_officer: 'Співробітника Секретаріату', gp: 'Генерального прокурора штату NG', gp_dep: 'Заступника Генерального прокурора',
  pros_sr: 'Старшого прокурора', pros: 'Прокурора', judge_appeal: 'Судді Апеляційного суду', judge: 'Судді першої інстанції', court_sec: 'Судового секретаря',
  ka_head: 'Голови Колегії Адвокатів', ka_dep: 'Заступника голови Колегії Адвокатів', lawyer_sr: 'Старшого адвоката', lawyer: 'Адвоката',
  udo_head: 'Керівника УДО', udo_dep: 'Заступника керівника УДО', udo_off_sr: 'Старшого офіцера УДО', udo_off: 'Офіцера УДО',
  udo_agent_sr: 'Старшого агента УДО', udo_agent: 'Агента УДО', trainee: 'Стажера', trainee_pros: 'Стажера прокуратури', trainee_ka: 'Стажера адвокатури',
  instructor: 'Інструктора Академії',
};
for (const [k, g] of Object.entries(GEN)) if (POS[k]) POS[k].gen = g;

const MINISTRIES = {
  mvs: { name: 'Міністерство внутрішніх справ', minister: 'min_mvs', nick: 'МВС' },
  mo: { name: 'Міністерство оборони', minister: 'min_mo', nick: 'МО' },
  mju: { name: 'Міністерство юстиції', minister: 'min_mju', nick: 'МЮ' },
  mf: { name: 'Міністерство фінансів', minister: 'min_mf', nick: 'МФ' },
  moz: { name: "Міністерство охорони здоров'я", minister: 'min_moz', nick: 'МОЗ' },
  mip: { name: 'Міністерство інформаційної політики', minister: 'min_mip', nick: 'МІП' },
};

const MINISTERS = Object.values(MINISTRIES).map((m) => m.minister);
const CABINET = ['pm', 'vpm', 'kau', ...MINISTERS];

// Хто призначає на посаду і яким актом (Система підвищення, Закон про ДВВ); approve — чиє письмове погодження потрібне
const APPOINT = {
  trainee: { by: ['kau', 'pm', 'vpm'], act: 'РОЗ', law: 'ст. 3.2.1 Статуту ДВВ' },
  trainee_pros: { by: ['gp', 'kau', 'pm', 'vpm'], act: 'НАК', law: 'ст. 3.2.2 Закону про ДВВ: наказ Генерального прокурора (стажування в ОГП)' },
  trainee_ka: { by: ['ka_head', 'kau', 'pm', 'vpm'], act: 'РОЗ', law: 'ст. 3.2.2 Закону про ДВВ: розпорядження Голови КА (стажування в Колегії)' },
  instructor: { by: ['kau', 'pm', 'vpm'], act: 'РОЗ', law: 'ст. 3.2.3 Статуту ДВВ: інструкторів призначає Керівник Апарату Уряду' },
  sec_officer: { by: ['kau', 'pm', 'vpm'], act: 'РОЗ', law: 'ст. 23 Закону про ДВВ' },
  udo_agent: { by: ['udo_head', 'pm', 'vpm'], act: 'НАК', law: 'ст. 3.2.2 Закону про ДВВ' },
  udo_agent_sr: { by: ['udo_head', 'pm', 'vpm'], act: 'НАК', law: 'Етап ІІ Системи підвищення' },
  udo_off: { by: ['udo_head', 'pm', 'vpm'], act: 'НАК', law: 'Етап ІІ Системи підвищення' },
  udo_off_sr: { by: ['udo_head', 'pm', 'vpm'], act: 'НАК', law: 'Етап ІІ Системи підвищення (квота 4)' },
  udo_dep: { by: ['udo_head'], act: 'НАК', approve: 'pm', law: 'Етап ІІ: наказ Керівника УДО за погодженням з ПМ' },
  udo_head: { by: ['pm'], act: 'УКЗ', law: 'ст. 6.1 Закону про ДВВ' },
  lawyer: { by: ['ka_head'], act: 'РОЗ', approve: 'min_mju', law: 'ст. 3.2.2: спільне рішення Мін’юсту та розпорядження Голови КА' },
  lawyer_sr: { by: ['ka_head'], act: 'РОЗ', law: 'Етап ІІІ Системи підвищення (квота 4)' },
  ka_dep: { by: ['ka_head'], act: 'РОЗ', approve: 'min_mju', law: 'Етап ІІІ: за погодженням з Міністром юстиції' },
  ka_head: { by: ['vpm', 'pm'], act: 'РОЗ', law: 'Вищі посади: розпорядження Віцепрем’єра за поданням Мін’юсту' },
  pros: { by: ['gp'], act: 'НАК', law: 'ст. 3.2.2: наказ Генерального прокурора' },
  pros_sr: { by: ['gp'], act: 'НАК', law: 'Етап IV (квота 3)' },
  gp_dep: { by: ['gp'], act: 'НАК', law: 'Етап IV (квота 2)' },
  court_sec: { by: ['judge_appeal', 'judge'], act: 'СУД', approveFor: { judge: 'judge_appeal' }, law: 'ст. 14.2 Закону про судоустрій' },
  judge: { by: ['judge_appeal'], act: 'СУД', law: 'ст. 12.2 Закону про судоустрій' },
  vpm: { by: ['pm'], act: 'УКЗ', law: 'Конституція штату NG' },
  kau: { by: ['pm'], act: 'УКЗ', law: 'ст. 6.1 Закону про ДВВ' },
  npu_head: { by: ['pm'], act: 'УКЗ', law: 'ст. 12.3 Закону про ДВВ' },
  dep_min: { by: ['pm', 'vpm', ...MINISTERS], act: 'НАК', law: 'ст. 6.1 Закону про ДВВ' },
  ...Object.fromEntries(MINISTERS.map((k) => [k, { by: ['pm'], act: 'УКЗ', law: 'ст. 6.1 Закону про ДВВ' }])),
};

// Повноваження, які міністр може делегувати наказом на строк до 14 днів
const POWERS = {
  blacklist: 'Внесення / виключення з Реєстру обмеженого доступу (Чорного списку)',
  companies: 'Державна реєстрація організацій',
  unmarked: 'Ведення Реєстру спеціалізованого немаркованого транспорту',
  expertise: 'Нормативно-правові висновки щодо проєктів урядових рішень',
  dvk: 'Розгляд скарг на посадових осіб ДВК',
  supply: 'Оперативне погодження заявок на постачання',
  warehouse: 'Взаємодія щодо складського обліку',
  guard: 'Організаційні наради та інспекції вартової служби',
  passes: 'Видача перепусток',
};
const DELEGABLE = {
  min_mo: { to: ['kau', 'vpm'], powers: ['supply', 'warehouse', 'guard', 'passes'], law: 'ст. 14 Закону про ДВВ' },
  min_mju: { to: ['dep_min', 'kau'], powers: ['companies', 'unmarked', 'blacklist', 'expertise', 'dvk'], law: 'ст. 16 Закону про ДВВ' },
};

const VIOLATIONS = [
  'Сон або бездіяльність на робочому місці чи посту',
  'Відсутність доповідей з поста кожні 15 хвилин',
  'Самовільне залишення поста або Капітолію',
  'Порушення дрес-коду чи форми одягу',
  'Некоректне спілкування, лайка, хамство',
  'Виконання обов’язків без службового посвідчення',
  'Ігнорування офіційних викликів',
  'Неподання себе під час контакту / служба без бодікамери',
  'Нетабельний бронежилет',
  'Перебування на території угруповань без підстави',
  'Залишення без допомоги пораненого колеги',
  'Неведення журналу аудиту підвищень / порушення правил переведення',
  'Порушення правил автопарку, майна, неповернення зброї',
];

const REPRIMANDS = {
  remark: { name: 'Усне зауваження', points: 0.5 },
  written: { name: 'Письмова догана', points: 1 },
  strict: { name: 'Сувора догана', points: 2 },
};

// Третій рядок шапки бланка для підрозділів
const SIGNATURE_ORG = {
  km: 'ДЕРЖАВНА ВИКОНАВЧА ВЛАДА ШТАТУ NG', sec: 'АПАРАТ УРЯДУ ШТАТУ NG', academy: 'ДЕРЖАВНА ВИКОНАВЧА ВЛАДА ШТАТУ NG',
  ogp: 'ОФІС ГЕНЕРАЛЬНОГО ПРОКУРОРА ШТАТУ NG', court: 'СУД ШТАТУ NG', ka: 'ДЕРЖАВНА КОЛЕГІЯ АДВОКАТІВ ШТАТУ NG', udo: 'УПРАВЛІННЯ ДЕРЖАВНОЇ ОХОРОНИ ШТАТУ NG',
};

// Органи, від імені яких працюють у застосунку; у кожного свій профіль, журнал і нумерація
const SIDES = {
  gov: { name: 'Уряд', full: 'Кабінет Міністрів та Апарат Уряду', about: 'Укази, розпорядження, накази міністрів, постанови Кабміну, закони, кадрові акти', positions: ['pm', 'vpm', 'kau', ...MINISTERS, 'dep_min', 'npu_head', 'sec_officer', 'instructor', 'trainee'] },
  court: { name: 'Суд', full: 'Суд штату NG', about: 'Ухвали, вироки, рішення, ордери, реабілітація, кадрові розпорядження', positions: ['judge', 'judge_appeal', 'court_sec'] },
  ogp: { name: 'Прокуратура', full: 'Офіс Генерального прокурора', about: 'Постанови, обвинувальні акти, приписи, запити, перевірки, накази', positions: ['pros', 'pros_sr', 'gp_dep', 'gp', 'trainee_pros'] },
  ka: { name: 'Колегія Адвокатів', full: 'Державна Колегія Адвокатів', about: 'Розпорядження Голови, призначення, стягнення, рапорти', positions: ['ka_head', 'ka_dep', 'lawyer_sr', 'lawyer', 'trainee_ka'] },
  udo: { name: 'Держохорона', full: 'Управління державної охорони', about: 'Накази Керівника, кадрові акти, рапорти, передача затриманих', positions: ['udo_head', 'udo_dep', 'udo_off_sr', 'udo_off', 'udo_agent_sr', 'udo_agent'] },
};

/** Чиї повноваження має людина: Віцепрем’єр — і Прем’єр-міністра, заступник міністра — і свого міністра. */
const effective = (me) => new Set([me?.position, ...(me?.position === 'vpm' ? ['pm'] : []), ...(me?.position === 'dep_min' && MINISTRIES[me.ministry] ? [MINISTRIES[me.ministry].minister] : [])].filter(Boolean));

const posTitle = (key, person) => {
  if (!key) return 'Громадянин';
  if (key === 'other') return person?.title || 'Громадянин';
  if (key === 'dep_min' && person?.ministry) return `Заступник Міністра (${MINISTRIES[person.ministry]?.nick ?? ''})`;
  return POS[key]?.title ?? key;
};
// Те саме в родовому відмінку: «з посади Міністра фінансів»
const posTitleGen = (key, person) => {
  if (!key) return 'громадянина';
  if (key === 'other') return person?.title || 'громадянина';
  if (key === 'dep_min' && person?.ministry) return `Заступника Міністра (${MINISTRIES[person.ministry]?.nick ?? ''})`;
  return POS[key]?.gen ?? POS[key]?.title ?? key;
};

module.exports = { POS, MINISTRIES, MINISTERS, CABINET, APPOINT, POWERS, DELEGABLE, VIOLATIONS, REPRIMANDS, SIGNATURE_ORG, SIDES, effective, posTitle, posTitleGen };
