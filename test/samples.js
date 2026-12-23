// Приклади кожного виду документа з вигаданими людьми. NOW — незмінний час, щоб тексти порівнювалися дослівно.
const H = 3600e3;
const NOW = Date.UTC(2026, 11, 6, 12, 0);

const people = [
  { id: 'p1', name: 'Орест Взірець', passport: '101', position: 'pros' },
  { id: 'p2', name: 'Дарина Приклад', passport: '102', position: 'court_sec' },
  { id: 'p3', name: 'Марко Зразок', passport: '103', position: 'udo_off' },
  { id: 'p4', name: 'Леся Тестова', passport: '104', position: 'judge' },
  { id: 'p5', name: 'Ігор Шаблон', passport: '105', position: 'ka_head' },
  { id: 'p6', name: 'Ніна Бланк', passport: '106', position: 'dep_min', ministry: 'mju' },
  { id: 'p7', name: 'Юрій Макет', passport: '107', position: 'gp' },
  { id: 'p8', name: 'Роман Умовник', passport: '108', position: 'trainee_ka' },
  { id: 'p9', name: 'Ольга Чернетка', passport: '109', position: 'kau' },
];
const cases = [
  { id: 'c1', no: null, court: 'first', kind: 'criminal', title: 'Обвинувачення Петра Умовного за ч. 1 ст. 5', accusedCount: 1, plaintiff: { name: 'Офіс Генерального прокурора штату NG', passport: '', personId: 'p1' }, defendant: { name: 'Петро Умовний', passport: '777' }, status: 'filed', docs: [] },
  { id: 'c2', no: 'А-004/2026', court: 'appeal', kind: 'civil', title: 'Позов про поновлення', plaintiff: { name: 'Ганна Позивач', passport: '55' }, defendant: { name: 'Держава NG', passport: '' }, status: 'hearing', hearing: { at: NOW + 5 * H, place: 'Капітолій' }, docs: [], judgeId: 'other' },
  { id: 'c3', no: null, court: 'first', kind: 'criminal', title: 'Обвинувачення двох осіб', accusedCount: 2, plaintiff: { name: 'Офіс Генерального прокурора штату NG', passport: '', personId: 'p1' }, defendant: { name: 'Перша Особа, Друга Особа', passport: '' }, status: 'filed', docs: [] },
];

const text = 'Вступний рядок про **Петра Умовного**.\n- перший пункт\n- другий пункт зі статтею 5 (доказ: https://imgur.com/abc)\nДокази: https://imgur.com/x';
const parts = { descr: 'Описова частина.', motive: 'Мотивувальна частина, зв\'язок доведено.', extra: '1. Перший додатковий пункт\nДругий додатковий пункт' };
const man = { name: 'Петро Умовний', passport: '777' };
const at = NOW + 30 * H;

/** [посада, вид документа, поля] */
const samples = [];
const add = (positions, type, ...inputs) => { for (const p of positions) for (const i of inputs) samples.push([p, type, i]); };
const J = ['judge', 'judge_appeal'];
const PR = ['gp', 'gp_dep', 'pros_sr', 'pros'];

add(['gp'], 'nak', { title: 'Про призначення прокурора', points: 'Призначити особу.\nКонтроль лишаю за собою.' }, { title: 'Про порядок', points: 'Розділ I\n1.1. Перше\n1.2. Друге' });
for (const kind of ['open', 'accept', 'permit', 'close', 'release', 'kpz', 'short', 'requalify', 'bring', 'block', 'other']) add(['pros'], 'post', { kind, text });
add(PR, 'post', { kind: 'open', text }, { kind: 'sp', kf: 'КФ-12', text }, { kind: 'suspend', person: 'p3', rank: 'line', hours: 48, text });
add(['gp', 'gp_dep'], 'post', { kind: 'immune', text });
add(PR, 'obv', { court: 'first', text }, { court: 'appeal', text });
add(PR, 'prp', { org: 'НПУ', text });
add(PR, 'zap', { org: 'СБУ', hours: 21, text }, { org: 'ЕМД', hours: 24, text });
add(['gp', 'gp_dep'], 'post_inspect', { org: 'НПУ', kind: 'Планова', at, head: 'p7', staff: 'Орест Взірець', subject: ['Службова документація'], details: '' },
  { org: 'ДВК', kind: 'Позапланова', ground: 'Системні скарги громадян', at, head: 'p7', subject: ['Службова документація', 'Зберігання зброї та складу'], details: 'за зверненням' });
for (const kind of ['grant', 'deny', 'measure', 'recusal', 'close']) add(['judge_appeal'], 'ukh', { kind, case: 'c2', ...parts });
add(J, 'ukh',
  { kind: 'open', case: 'c1', hearingAt: at, place: 'Зала судових засідань, Капітолій', ...parts },
  { kind: 'nomotion', case: 'c1', defects: 'Немає доказів', ...parts },
  { kind: 'refuse', case: 'c1', refuseGround: 'Справа непідсудна цьому суду', ...parts },
  { kind: 'license_annul', submitter: 'p5', lawyer: man, licenseGround: 'Визнання адвоката винним у вчиненні умисного злочину', ...parts },
  { kind: 'composition', case: 'c1', secretary: 'p2', guard: ['udo'] },
  { kind: 'composition', case: 'c3', secretary: 'p3', closed: true, closedGround: 'Справа містить державну таємницю', guard: ['udo', 'kord', 'sbu'], others: 'Іван — свідок\nОлена — експерт', extra: 'Додатково' },
  { kind: 'composition', case: 'c1', prosecution: 'Орест', defense: [{ name: 'Петро Умовний', passport: '777', role: 'Підсудний' }, { name: 'Ігор Шаблон', passport: '', role: 'Захисник (адвокат)' }], guard: [] },
  { kind: 'postpone', case: 'c1', postponeGround: 'composition', absent: ['secretary', 'lawyer', 'dbr'], hearingAt: at, place: 'Капітолій', reason: 'Обставини' },
  { kind: 'postpone', case: 'c1', postponeGround: 'motion', movant: 'адвокатом Ігорем', hearingAt: at, place: 'Капітолій' },
  { kind: 'postpone', case: 'c1', postponeGround: 'notice', hearingAt: at, place: 'Капітолій' },
  { kind: 'postpone', case: 'c1', postponeGround: 'evidence', hearingAt: at, place: 'Капітолій' },
  { kind: 'postpone', case: 'c1', postponeGround: 'other', reason: 'Технічна причина', hearingAt: at, place: 'Капітолій' });
add(['judge_appeal'], 'ukh', { kind: 'judge_suspend', case: 'c2', judgePerson: 'p4', hours: 24, ...parts }, { kind: 'license_annul', case: 'c2', submitter: 'p6', lawyer: man, licenseGround: 'Визнання адвоката винним у вчиненні умисного злочину', ...parts });
add(J, 'vyr',
  { case: 'c1', defendant: man, articles: 'ч. 1 ст. 5 КК', verdict: 'guilty', punishment: 'позбавлення волі строком 4 роки', defense: 'lawyer', defender: 'Ігор Шаблон', ...parts },
  { case: 'c1', defendant: man, articles: 'ч. 1 ст. 5 КК', verdict: 'guilty', punishment: 'позбавлення волі строком 8 років', heavy: true, defense: 'refused', dbr: true, dbrRep: 'слідчий Марко', dbrPosition: 'підтримує', ...parts },
  { case: 'c1', defendant: man, articles: 'ч. 1 ст. 5 КК', verdict: 'acquit', defense: 'lawyer', defender: 'Ігор Шаблон', ...parts });
add(J, 'sud_rehab', { person: man, articles: [{ article: 'ст. 5 КК', gravity: 'minor' }, { article: 'ст. 9 КК', gravity: 'extreme' }], served: 'pardoned', pardonDoc: 'УКЗ-030', fines: true, paid: true, absent: true, gpConsent: true }, { person: man, articles: [{ article: 'ст. 7 КК', gravity: 'grave' }], served: 'served', fines: true, paid: true, absent: true, gpConsent: true });
for (const kind of ['admin', 'civil', 'labor', 'order']) add(J, 'sud', { case: 'c1', kind, decision: 'part', ...parts });
add(['judge_appeal'], 'sud', { case: 'c2', kind: 'const', decision: 'yes', ...parts }, { case: 'c2', kind: 'civil', decision: 'no', ...parts });
for (const kind of ['ОРД-АРЕШТ', 'ОРД-ОБШУК', 'ОРД-ОБШУК-ТЗ', 'ОРД-ВИЛУЧЕННЯ']) add(J, 'ord', { kind, basis: 'КФ-12', motionBy: 'прокурор Орест Взірець', target: man, object: 'будинок 5', until: at, scope: 'У межах закону' });
add(J, 'ord', { kind: 'ОРД-БЛОКУВАННЯ', basis: 'КФ-12', motionBy: 'прокурор', target: man, object: 'рахунок 1', until: NOW + 96 * H, scope: 'Блокування', secret: true }, { kind: 'ОРД-АРЕШТ', case: 'c1', basis: 'КФ-12', motionBy: 'прокурор', target: man, until: at, scope: 'Затримання', unknown: true });
add(['judge_appeal'], 'ord', { kind: 'ОРД-ІМУНІТЕТ', basis: 'КФ-12', motionBy: 'Генеральний прокурор', target: man, until: at, scope: 'Призупинити' });
add([...J, ...PR, 'court_sec', 'trainee_pros'], 'raport', { kind: 'raport', to: 'p6', subject: 'Про роботу', text: 'Доповідаю.\nДругий рядок.' }, { kind: 'handover', to: 'p3', subject: 'Про передачу', text: 'Передано.' });
add(['judge'], 'raport', { kind: 'note', to: 'p5', subject: 'Записка', text: 'Текст.' });
add(['gp'], 'doruch', { to: 'p1', task: 'Перевірити\nДоповісти', deadline: at });
for (const kind of ['УХВ', 'ВИР', 'СУД', 'ОРД']) add(J, 'free', { kind, title: 'Про довільне', text });
for (const kind of ['ПОСТ', 'ОБВ', 'ПРП', 'ЗАП']) add(PR, 'free', { kind, title: 'Про довільне', text, head1: 'ДОВІДКА', head2: 'другий рядок' });
add(['gp'], 'free', { kind: 'НАК', title: 'Про довільне', text }, { kind: 'ДО', title: 'Про довільне', text });

// Уряд, Колегія Адвокатів, держохорона. «dep_min:mf» — заступник Міністра фінансів; номери-підстави — документи порталу
const PM = ['pm', 'vpm'];
const own = { title: 'Про порядок', points: 'Перший пункт.\nДругий пункт.' };
add(PM, 'ukz', own, { ...own, basis: 'Відповідно до статті 8 Конституції штату NG,', points: 'Розділ I\n1.1. Перше\n1.2. Друге' });
add(PM, 'ukz_appoint', { action: 'appoint', person: 'p3', position: 'udo_head', basis: 'за результатами відбору' }, { action: 'appoint', person: 'p3', position: 'min_mf' }, { action: 'dismiss', person: 'p6', ground: 'За власною заявою' }, { action: 'dismiss', person: 'p5' });
add(PM, 'ukz_heads', { org: 'sbu', candidate: man, rating: '95 балів', vote: '30 голосів «за»' });
add(PM, 'ukz_pardon', { convict: man, verdict: 'ВИР-004', articles: [{ article: 'ст. 5 КК' }, { article: 'ст. 9 КК' }], kind: 'Заміна покарання більш м’яким', details: 'штраф' });
add(PM, 'ukz_regime', { regime: 'vs', grounds: ['Збройна агресія', 'Масові заворушення'], groundsText: 'напад', territory: 'уся територія штату NG', days: 3, restrictions: ['Заборона масових зібрань'], bodies: ['НПУ', 'НГУ'] }, { regime: 'ns', grounds: ['Терористична загроза'], territory: 'Los Santos', days: 1, bodies: ['СБУ'] });
add(PM, 'ukz_regime_change', { action: 'extend', regime: 'vs', decree: 'УКЗ-002', days: 2, reason: 'загроза зберігається' }, { action: 'cancel', regime: 'vs', decree: 'УКЗ-002', reason: 'загрозу усунено' });
add(PM, 'ukz_bonus', { ...Object.fromEntries(['dvv', 'npu', 'sbu', 'dbr', 'ngu', 'dvk', 'emd'].map((k, i) => [`fund_${k}`, 1000000 + i])), tier_junior: 1000, tier_officer: 2000, tier_head: 3000, tier_deputy: 4000, tier_top: 50000 });
add(PM, 'ukz_award', { recipient: man, place: 'НПУ', award: 'Державна нагорода штату NG', reason: 'за мужність' });
add(['pm', 'vpm', 'kau', 'ka_head'], 'roz', { category: 'Кадрове', ...own }, { category: 'Господарсько-майнове', ...own });
add(['ka_head'], 'roz_ka', { person: 'p8', position: 'lawyer', exam: true, conditions: true, basis: 'протокол іспиту' }, { person: 'p8', position: 'lawyer_sr' }, { person: 'p8', position: 'ka_dep' });
add(PM, 'roz_acting', { ministry: 'mf', person: 'p9', days: 7, reason: 'відсутність міністра' });
add(['min_mvs', 'min_mo', 'min_mju', 'min_mf', 'min_moz', 'min_mip', 'npu_head', 'udo_head', 'dep_min:mf'], 'nak', own);
add(['min_mo'], 'nak_delegation', { person: 'p9', powers: ['supply', 'passes'], days: 7 });
add(['min_mju', 'dep_min:mju'], 'nak_delegation', { person: 'p6', powers: ['blacklist', 'dvk'], days: 14 });
add(['min_mf', 'dep_min:mf'], 'nak_fin', { recipient: 'НПУ', amount: 2500000, purpose: 'премії', basis: 'УКЗ-002' }, { recipient: 'ДБР', amount: 1, purpose: 'за відомістю', basis: 'УКЗ-002' });
add(['min_mju', 'dep_min:mju', 'kau'], 'nak_blacklist', { person: man, dept: 'Судовий апарат', ground: 'Зрада інтересам служби', reason: 'ст. 5 КК', days: 30, basisDoc: 'НАК-007' }, { person: man, dept: 'Судовий апарат', ground: 'Зрада інтересам служби', reason: 'ст. 5 КК', days: 0 });
add(['min_mju', 'dep_min:mju', 'kau'], 'nak_unblacklist', { person: man, reason: 'строк минув' });
add(['min_mju', 'kau'], 'nak_company', { name: 'Ромашка', kind: 'ТОВ', regNo: '12', reason: 'порушення' });
add(['min_mju'], 'nak_lawyer_stop', { person: man, regNo: '7', ground: 'Закінчення терміну дії медичної карти', days: 3, reason: 'карта недійсна' });
add(['min_mju'], 'nak_lawyer_end', { person: man, regNo: '7' });
add(['kau', 'pm', 'vpm'], 'roz_car', { model: 'Granger', plate: 'NG001', person: 'p3', purpose: 'супровід' });
add(['kau', 'pm', 'vpm'], 'roz_car_off', { model: 'Granger', plate: 'NG001', holder: 'Марко Зразок', reason: 'ремонт' });
const vote = { meetingNo: '4', meetingAt: NOW, za: 5, proty: 1, utr: 0 };
add(PM, 'pkm', { title: 'Про бюджет', text: 'Затвердити бюджет.\nКонтроль — Мінфіну.', ...vote });
add(PM, 'rkdo', { matter: 'gp', title: 'Про призначення Генерального прокурора', text: 'Призначити особу.', ...vote }, { matter: 'judge_appeal', title: 'Про суддю', text: 'Звільнити.', ...vote }, { matter: 'other', title: 'Про інше', text: 'Вирішили.', ...vote }, { matter: 'impeachment', text: 'Усунути.', ...vote });
add(PM, 'law', { title: 'Про прапор', text: 'Стаття 1. Прапор.\nСтаття 2. Колір.', adoptedAt: NOW });

// Кадрові акти: еталон — кадрові дії порталу
for (const to of ['trainee', 'trainee_udo', 'udo_agent', 'trainee_ka', 'lawyer', 'trainee_pros', 'pros']) add(['kau'], 'hr_hire', { person: man, to });
add(PM, 'hr_hire', { person: man, to: 'trainee' });
add(['udo_head'], 'hr_hire', { person: man, to: 'trainee_udo' }, { person: man, to: 'udo_agent' });
add(['ka_head', 'ka_dep'], 'hr_hire', { person: man, to: 'trainee_ka' });
add(['udo_dep'], 'hr_hire', { person: man, to: 'trainee_udo' });
add(['kau'], 'hr_appoint', { person: man, from: 'trainee', to: 'sec_officer', reason: 'залік складено' }, { person: man, from: 'udo_agent', to: 'trainee_ka', basis: 'за рапортом' });
add(PM, 'hr_appoint', { person: man, from: 'lawyer', to: 'ka_head' }, { person: man, from: 'trainee', to: 'udo_agent' }, { person: man, from: 'trainee', to: 'dep_min:mf' });
add(['min_mf'], 'hr_appoint', { person: man, from: 'trainee', to: 'dep_min:mf', reason: 'відбір' });
add(['udo_head'], 'hr_appoint', { person: man, from: 'udo_agent', to: 'udo_off' }, { person: man, from: 'udo_off_sr', to: 'udo_off' }, { person: man, from: 'udo_off_sr', to: 'udo_dep', approvedBy: "Прем'єр-міністр штату NG Ніна Бланк" });
add(['ka_head'], 'hr_appoint', { person: man, from: 'lawyer', to: 'lawyer_sr' });
add(['judge_appeal'], 'hr_appoint', { person: man, from: 'trainee', to: 'judge' }, { person: man, from: 'trainee', to: 'court_sec' });
add(['judge'], 'hr_appoint', { person: man, from: 'trainee', to: 'court_sec', approvedBy: 'Суддя Апеляційного суду Ніна Бланк' });
for (const [p, from] of [['pm', 'kau'], ['vpm', 'udo_off'], ['kau', 'sec_officer'], ['min_mf', 'dep_min:mf'], ['min_mju', 'lawyer'], ['udo_head', 'udo_agent'], ['ka_head', 'lawyer'], ['judge_appeal', 'court_sec']]) {
  add([p], 'hr_reprimand', { person: man, from, kind: 'remark', violation: 'Запізнення' }, { person: man, from, kind: 'remark', second: true, violation: 'Запізнення', details: 'двічі' }, { person: man, from, kind: 'written', had: 1, violation: 'Запізнення' });
  add([p], 'hr_lift', { action: 'lift', person: man, kind: 'written', repNo: 'НАК-012', reason: 'нормативи виконано' }, { action: 'cancel', person: man, repNo: 'НАК-012', reason: 'скарга слушна' }, { action: 'cancel', person: man });
  if (p !== 'ka_head') add([p], 'hr_suspend', { person: man, from, hours: 24, ground: 'перевірка' });
  if (p !== 'ka_head') add([p], 'hr_dismiss', { person: man, from, ground: 'За власним бажанням' });
}
add(['pm'], 'hr_reprimand', { person: man, from: 'kau', kind: 'strict', had: 2, violation: 'Запізнення' });
for (const from of ['judge', 'gp', 'lawyer', 'pros']) add(PM, 'hr_dismiss', { person: man, from, ground: 'Неактивність понад 3 календарні дні без схваленої відпустки (п. 4.3 Правил лідерів)' });

add(['pm', 'vpm', 'kau', 'dep_min:mf', 'npu_head', 'sec_officer', 'ka_head', 'lawyer', 'udo_head', 'udo_agent', 'trainee'], 'raport', { kind: 'raport', to: 'p6', subject: 'Про роботу', text: 'Доповідаю.' });
add(['pm', 'vpm', 'kau', 'min_moz', 'dep_min:mf', 'npu_head', 'ka_head', 'udo_head'], 'doruch', { to: 'p1', task: 'Перевірити\nДоповісти', deadline: at });
for (const kind of ['УКЗ', 'РОЗ', 'ДО']) add(PM, 'free', { kind, title: 'Про довільне', text });
add(['kau', 'ka_head'], 'free', { kind: 'РОЗ', title: 'Про довільне', text });
add(['min_mip', 'dep_min:mf', 'npu_head', 'udo_head'], 'free', { kind: 'НАК', title: 'Про довільне', text });

module.exports = { NOW, people, cases, samples };
