// Надсилання в канал Discord: після натискання «Надіслати» або в час, який призначила людина.
const { fail, UserError } = require('./engine/util');

const FILES = 10;
const BYTES = 8e6;
const TIMEOUT = 60000;
// Запит точно не дійшов до Discord — повторити безпечно
const OFFLINE = /ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|ADDRESS_UNREACHABLE|CONNECTION_REFUSED|PROXY_CONNECTION_FAILED)/;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Аркуші — порціями, які Discord приймає одним повідомленням. */
function batches(files) {
  const out = [[]];
  let size = 0;
  for (const f of files) {
    if (out.at(-1).length && (out.at(-1).length === FILES || size + f.data.length > BYTES)) { out.push([]); size = 0; }
    out.at(-1).push(f);
    size += f.data.length;
  }
  return out;
}

// Discord не приймає імен зі словами discord і clyde
const author = (name) => String(name ?? '').replace(/discord|clyde/gi, '').trim().slice(0, 80);

const REASON = {
  10015: 'вебхук видалено. Створіть новий і впишіть його адресу', 50027: 'адреса вебхука неправильна', 10003: 'канал або гілку видалено', 40005: 'файл завеликий для цього сервера',
  220001: 'це форум-канал: у місці публікації впишіть «Назву теми»', 220003: 'назва теми діє лише у форум-каналі: приберіть її',
};

function createSender(request) {
  async function call(url, init, tries = 3) {
    let r;
    try {
      r = await request(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT), ...init() });
    } catch (e) {
      const text = (e?.name === 'TimeoutError' ? 'Discord не відповів за хвилину. Перевірте в каналі, чи не з’явилося повідомлення, перш ніж надсилати ще раз.' : 'Немає зв’язку з Discord. Перевірте інтернет.');
      throw Object.assign(new UserError(text), { offline: OFFLINE.test(`${e?.message} ${e?.cause?.message}`) });
    }
    const body = await r.json().catch(() => ({}));
    if (r.ok) return body;
    if (r.status === 429 && tries > 1) { await wait(Math.min(20, Number(body.retry_after) || 2) * 1000 + 250); return call(url, init, tries - 1); }
    return fail(`Discord не прийняв: ${REASON[body.code] ?? (r.status === 429 ? 'забагато повідомлень, зачекайте хвилину' : r.status >= 500 ? 'збій на боці Discord, спробуйте пізніше' : body.message || `помилка ${r.status}`)}.`);
  }

  return {
    check: (url) => call(url.split('?')[0], () => ({ method: 'GET' })),

    /** files: [{ name, data }]; thread — назва нової теми у форум-каналі. */
    async send(url, { text, name, avatar, thread, files }) {
      if (text.length > 2000) fail(`Текст задовгий для Discord: ${text.length} знаків із 2000.`);
      const target = new URL(url);
      target.searchParams.set('wait', 'true');
      const parts = batches(files);
      for (const [i, part] of parts.entries()) {
        const payload = {
          content: i ? '' : text, username: author(name) || undefined, avatar_url: avatar || undefined, thread_name: !i && thread ? thread : undefined,
          // Тег спрацьовує, лише якщо людина сама вписала його в текст; @everyone — ніколи
          allowed_mentions: { parse: ['users', 'roles'] },
          attachments: part.map((f, id) => ({ id, filename: f.name })),
        };
        let sent;
        try {
          sent = await call(target.href, () => {
            const form = new FormData();
            form.set('payload_json', JSON.stringify(payload));
            part.forEach((f, id) => form.set(`files[${id}]`, new Blob([f.data], { type: 'image/png' }), f.name));
            return { method: 'POST', body: form };
          });
        } catch (e) {
          if (i) e.offline = false;
          if (i) e.message = `Надіслано частину аркушів (${i} з ${parts.length} повідомлень). ${e.message}`;
          throw e;
        }
        if (!i && thread && sent.channel_id) target.searchParams.set('thread_id', sent.channel_id);
      }
    },
  };
}

module.exports = { createSender, batches };
