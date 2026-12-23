// Таблиці для Excel: UTF-8 з BOM, роздільник «;» (так Excel відкриває файл з українськими налаштуваннями одразу по стовпцях)

// Невидимий «з’єднувач слів» (U+2060) перед номером із цифр: Excel бачить текст, а не число, тож не губить нулі
// спереду («0012345») і не перетворює довгі номери на 1,23E+15. Варіант ="0012345" — це формула, а формули
// таблиця не виконує навмисно (захист нижче), тож обрано невидимий знак: він нічого не обчислює й не видний на екрані
const KEEP = '\u2060';
/** Клітинка: формула з таблиці не виконується (апостроф спереду), номери з цифр лишаються текстом, лапки й переноси — в лапках. */
const cell = (v) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  else if (/^(0\d+|\d{12,})$/.test(s)) s = KEEP + s;
  return /[";\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (head, rows) => `﻿${[head, ...rows].map((r) => r.map(cell).join(';')).join('\r\n')}\r\n`;

/** Таблиця з файлу: роздільник «;», «,» або табуляція (за першим рядком), лапки, переноси в лапках, BOM. */
function parseCsv(text) {
  const src = String(text ?? '').replace(/^\uFEFF/, '');
  const first = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = ['\t', ';', ','].map((c) => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cur += '"'; i += 1; } else if (c === '"') quoted = false; else cur += c;
    } else if (c === '"' && cur === '') quoted = true;
    else if (c === sep) { row.push(cur); cur = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  // Невидимий знак і апостроф, які ставить вивантаження, прибираються
  return rows.map((r) => r.map((x) => x.replace(new RegExp(KEEP, 'g'), '').replace(/^'(?=[=+\-@])/, '').trim())).filter((r) => r.some(Boolean));
}

module.exports = { toCsv, parseCsv, cell, KEEP };
