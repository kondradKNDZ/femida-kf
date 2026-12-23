// Спільне для текстів документів: назви законів, нумерація пунктів, особа з паспортом
const L = {
  dvv: 'Закону штату NG «Про Державну Виконавчу Владу (ДВВ) та Кабінет Міністрів штату NG»',
  docs: 'Закону штату NG «Про державні документи»',
  pros: 'Закону штату NG «Про органи прокуратури»',
  court: 'Закону штату NG «Про судоустрій та здійснення правосуддя»',
  proc: 'Процесуального кодексу штату NG',
  regime: 'Закону штату NG «Про надзвичайний та воєнний стан на території штату NG»',
  adv: 'Закону штату NG «Про адвокатуру та адвокатську діяльність»',
};

const lines = (t) => String(t ?? '').split(/\r?\n/).map((s) => s.replace(/^\s*\d+[.)](?![\d.])\s*/, '').trim()).filter(Boolean);
const numbered = (arr, from = 1) => arr.map((s, i) => `${i + from}. ${s}`);
const OWN_NUMBER = /^\s*\d+(?:\.\d+)+\.?(?=[\s.,:]|$)/;
const OWN_HEADING = /^\s*(?:розділ\S*\s+[IVXLCІ\d]+|глава\s+\d+)(?=[\s.,:]|$)/i;
const ownStructure = (t) => {
  const rows = String(t ?? '').split(/\r?\n/);
  return rows.some((s) => OWN_HEADING.test(s)) || rows.filter((s) => OWN_NUMBER.test(s)).length >= 2;
};
const asIs = (t) => String(t ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const points = (t, tail = []) => (ownStructure(t) ? [...asIs(t), ...tail] : numbered([...lines(t), ...tail]));
const ogpText = (t) => {
  let n = 0;
  return String(t ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean).map((x) => {
    const m = x.match(/^[-–—•]\s*(.+)$/);
    return m ? `${n += 1}. ${m[1]}` : x;
  });
};
const who = (c) => (c ? `${c.name}${c.passport ? ` з номером паспорта ${c.passport}` : ''}` : '—');
const effective = 'Цей акт набирає чинності з моменту його оприлюднення на Державному порталі штату NG.';
const inForce = 'Цей наказ набирає чинності з моменту підписання та офіційного оприлюднення.';

// Хто підписує розпорядження — у родовому відмінку для шапки
const GENITIVE = {
  pm: "Прем'єр-міністра штату NG", vpm: "Віцепрем'єр-міністра штату NG", kau: 'Керівника Апарату Уряду',
  ka_head: 'Голови Державної Колегії Адвокатів', udo_head: 'Керівника Управління державної охорони', gp: 'Генерального прокурора штату NG',
};
const DECREE = ['УКАЗ', "ПРЕМ'ЄР-МІНІСТРА ШТАТУ NG"];

module.exports = { L, GENITIVE, DECREE, lines, numbered, points, ogpText, who, effective, inForce };
