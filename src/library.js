// Бібліотека зразків: зв’язок із сервером (тека server/). Переглядати можна без входу, ділитися — після входу через Discord.
const { UserError, fail, must } = require('./engine/util');

const OFFLINE = 'Бібліотека зараз недоступна. Перевірте інтернет. Обрані зразки працюють і без неї.';

/** session: { get, set } — де зберігається вхід. */
function createLibrary({ url, request, session }) {
  /** anonymous — без входу: запит не несе сесії (звіт про проблему не має нести імені). */
  async function ask(path, body, wait = 20000, { anonymous = false } = {}) {
    // 503 — сервера немає чи він недоступний: звіт про проблему тоді йде формою на GitHub
    must(url, 'У цій збірці бібліотеки немає.', 503);
    const key = anonymous ? '' : session.get();
    let r;
    let data;
    try {
      r = await request(`${url}${path}`, {
        method: body ? 'POST' : 'GET', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(wait),
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: body ? JSON.stringify(body) : undefined,
      });
      data = await r.json();
    } catch {
      return fail(OFFLINE, 503);
    }
    if (r.status === 401 && key) session.set('');
    if (!r.ok) throw new UserError(typeof data?.error === 'string' ? data.error : OFFLINE, r.status);
    return data;
  }

  return {
    on: Boolean(url),
    signedIn: () => Boolean(session.get()),
    /** Без query — увесь список (до 2000); з query — сторінка: { items, next }. */
    list: (query) => ask(`/list${query ? `?${new URLSearchParams(query)}` : ''}`),
    item: (id) => ask(`/item/${encodeURIComponent(id)}`),
    take: (id) => ask('/take', { id }),
    async login(token) { session.set((await ask('/login', { token })).session); },
    logout: () => session.set(''),
    mine: () => ask('/mine'),
    // Перевірка тексту триває кілька секунд
    share: (x) => ask('/share', x, 110000),
    report: (id, reason) => ask('/report', { id, reason }),
    vote: (id, on) => ask('/vote', { id, on: on === true }),
    remove: (id) => ask('/remove', { id }),
    desk: () => ask('/desk'),
    decide: (x) => ask('/decide', x),
    /** Звіт про проблему розробникові (у Telegram через сервер): { version, os, error, text, contact }. Без сесії: імені Discord сервер не дізнається. */
    problem: (x) => ask('/problem', x, 20000, { anonymous: true }),
  };
}

module.exports = { createLibrary };
