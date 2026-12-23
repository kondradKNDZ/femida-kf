// Звіт про проблему: через сервер бібліотеки в Telegram розробника, а коли сервер недоступний — форма на GitHub.
const { must, clean, scrubText } = require('./engine/util');

const FORM = 'https://github.com/XomyakDru/ng-femida/issues/new';
// Текст у формі GitHub: адреса не має бути надто довгою
const FORM_TEXT = 1500;
// Коли звіт іде формою: сервера немає чи немає зв’язку (503), старий сервер без /problem (404), збій (500), межа за добу (429).
// Решта — 400 (порожній текст) і 502 (Telegram не прийняв) — показується людині, а текст лишається у вікні
const FALLBACK = [404, 429, 500, 503];

/** Адреса форми на GitHub з уже вписаними версією, системою, помилкою й текстом. */
function issueForm({ version, os, error }, text = '') {
  const q = new URLSearchParams({ template: 'bug.yml', version, os });
  if (error) q.set('error', error);
  if (text) q.set('steps', text.slice(0, FORM_TEXT));
  return `${FORM}?${q}`;
}

/**
 * info: { version, os, error } — те, що показано людині у вікні; error уже без імен, посилань і шляхів.
 * library.problem надсилає на сервер; open відкриває адресу в браузері.
 * → { sent: true } або { form: true }, коли сервер звітів не приймає, застарів чи немає зв’язку.
 */
async function sendProblem({ library, open, info, text, contact }) {
  const body = { ...info, text: scrubText(text), contact: clean(contact, 100) };
  must(body.text.replace(/\s/g, '').length >= 5, 'Опишіть, що сталося: від 5 знаків.');
  try {
    await library.problem(body);
    return { sent: true };
  } catch (e) {
    if (!FALLBACK.includes(e?.status)) throw e;
  }
  await open(issueForm(info, body.text));
  return { form: true };
}

module.exports = { sendProblem, issueForm };
