// Дрібні помічники: час (Київ), гроші, ідентифікатори, помилки для користувача
const crypto = require('crypto');

const MIN = 60 * 1000;
const H = 60 * MIN;
const D = 24 * H;

class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const fail = (message, status) => { throw new UserError(message, status); };
const must = (cond, message, status) => { if (!cond) fail(message, status); };

const uid = () => crypto.randomBytes(6).toString('hex');
const now = () => Date.now();

const fmt = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
const fmtDay = new Intl.DateTimeFormat('uk-UA', { timeZone: 'Europe/Kyiv', day: '2-digit', month: '2-digit', year: 'numeric' });
const when = (t) => (t ? fmt.format(new Date(t)).replace(',', '') : '—');
const day = (t) => (t ? fmtDay.format(new Date(t)) : '—');
const year = (t = now()) => Number(new Intl.DateTimeFormat('en', { timeZone: 'Europe/Kyiv', year: 'numeric' }).format(new Date(t)));

const money = (n) => `$${Math.round(Number(n) || 0).toLocaleString('uk-UA').replace(/\s/g, ' ')}`;

// Найдовший текст, який приймає поле чи абзац: близько 500 сторінок, щоб вставлений текст не обрізався
const LONG = 1000000;
// Текст користувача: обрізаний, без керувальних символів
const clean = (v, max = 4000) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
const num = (v) => {
  const n = Number(String(v ?? '').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/**
 * Сума, як її пишуть люди: «2 500 000», «2.500.000», «2,500,000», «$1 000,50». Крапка чи кома перед рівно трьома цифрами
 * ділить тисячі, перед однією-двома — копійки. Не число — null, а не мовчазний нуль.
 */
const amount = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v ?? '').replace(/[\s'’$₴]|грн\.?|дол\.?/gi, '');
  const m = s.match(/^(-?)(\d{1,3}(?:([.,])\d{3})(?:\3\d{3})*|\d+)(?:([.,])(\d{1,2}))?$/);
  // «1.000.50»: той самий знак не може ділити й тисячі, і копійки
  if (!m || (m[3] && m[3] === m[4])) return null;
  return Number(`${m[1]}${m[2].replace(/[.,]/g, '')}.${m[5] ?? 0}`);
};

// Мітка часу з київських «рік-місяць-день год:хв» (з урахуванням літнього часу)
const KYIV_PARTS = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function kyivTime(y, m, d, h = 0, mi = 0) {
  const want = Date.UTC(y, m - 1, d, h, mi);
  let t = want - 2 * H;
  for (let i = 0; i < 3; i += 1) {
    const p = Object.fromEntries(KYIV_PARTS.formatToParts(new Date(t)).map((x) => [x.type, Number(x.value)]));
    t += want - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  }
  return t;
}
// Дата з форми: мітка часу або рядок «РРРР-ММ-ДД[THH:MM]» (київський час; без часу — кінець дня)
function kyivParse(raw) {
  if (Number(raw)) return Number(raw);
  const m = String(raw ?? '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?$/);
  if (m) return m[4] === undefined ? kyivTime(+m[1], +m[2], +m[3], 23, 59) : kyivTime(+m[1], +m[2], +m[3], +m[4], +m[5]);
  return Date.parse(raw) || null;
}

// Паспорт (статік): лише цифри, від 1 до 7 знаків; пробіли й «#» на початку прибираються
const PASSPORT_RE = /^\d{1,7}$/;
const normPassport = (raw) => String(raw ?? '').replace(/\s+/g, '').replace(/^#+/, '');

// Без посилань і шляхів до файлів
const unlink = (text) => String(text ?? '')
  .replace(/(['"«])[^'"«»\n]*[\\/][^'"«»\n]*['"»]/g, '…')
  .replace(/\b[a-z][\w+.-]*:\/\/\S+|\bwww\.\S+|\bdiscord(?:app)?\.(?:gg|com)\/\S+/gi, '…')
  .replace(/(?<![\w])[a-z]:[\\/][^'"«»\n]*|\S*\\\S*|(?<=^|[\s(=:])~?\/\S+/gim, '…');
// Адреси пошти
const unmail = (text) => String(text ?? '').replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '…');
// Повідомлення про помилку для звіту: без пошти, посилань і шляхів до файлів, без довгих цитат (у лапках буває
// текст документа чи відповідь сервера з чужими даними), не довше 300 знаків
const scrub = (text) => unlink(unmail(text))
  .replace(/"[^"\n]{21,}"|«[^«»\n]{21,}»|“[^“”\n]{21,}”/g, '«…»')
  .replace(/\s+/g, ' ').trim().slice(0, 300);
// Текст людини для звіту: рядки лишаються, зникають пошта, посилання, шляхи, адреси вебхуків і схоже на ключі; не довше 2000 знаків
const scrubText = (text) => unlink(unmail(String(text ?? '').replace(/\r\n?/g, '\n')))
  .replace(/\b(?:api\/)?webhooks\/\d+\/[\w-]+/gi, '…')
  .replace(/[\w-]{40,}|\b[\w-]{24,}\.[\w-]{6,}\.[\w-]{20,}\b/g, '…')
  .replace(/[^\S\n]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n')
  .trim().slice(0, 2000);

module.exports = { LONG, PASSPORT_RE, normPassport, scrub, scrubText, MIN, H, D, UserError, fail, must, uid, now, when, day, year, money, clean, num, amount, kyivTime, kyivParse };
