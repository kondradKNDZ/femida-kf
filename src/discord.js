// «Увійти через Discord»: людина входить на сторінці Discord у своєму браузері. Для публікації вона сама обирає сервер і канал,
// і застосунок отримує лише право писати туди; для бібліотеки — тільки дізнається, хто це. Пароля не бачить, ключ доступу одразу відкликає.
const crypto = require('crypto');
const { fail, must, clean } = require('./engine/util');
const { webhookUrl } = require('./engine/targets');

const WAIT = 5 * 60 * 1000;
const API = 'https://discord.com/api/v10';


/** Чекає на повернення з Discord: сервер лише на 127.0.0.1 і для однієї відповіді тримає Rust (src-tauri/src/oauth.rs). */
async function listen(host, state, signal) {
  let port;
  try { port = await host.oauthListen(state); } catch { throw new Error('port'); }
  const stop = () => { host.oauthStop(port).catch(() => {}); };
  signal.addEventListener('abort', stop, { once: true });
  const code = host.oauthCode(port).catch((e) => { throw new Error(/cancel/.test(e?.message) ? 'cancel' : 'stop'); });
  code.catch(() => {});
  return { port, code, close: () => setTimeout(stop, 500) };
}

function createLogin({ clientId, request, open, host }) {
  let current = null;
  const post = async (path, body, headers = {}) => {
    const r = await request(`${API}${path}`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(body).toString(), signal: AbortSignal.timeout(30000) });
    return { ok: r.ok, body: await r.json().catch(() => ({})) };
  };

  /** use(відповідь Discord) — що зробити, поки ключ доступу чинний. */
  async function login(scope, use) {
    must(clientId, 'Вхід через Discord у цій збірці вимкнено.');
    // Повторне натискання скасовує попередню спробу
    current?.abort();
    const ctl = new AbortController();
    current = ctl;
    const timer = setTimeout(() => ctl.abort(), WAIT);
    const state = crypto.randomBytes(16).toString('hex');
    const verifier = crypto.randomBytes(48).toString('base64url');
    let back = null;
    try {
      back = await listen(host, state, ctl.signal);
      const redirect = `http://127.0.0.1:${back.port}/callback`;
      await open(`https://discord.com/oauth2/authorize?${new URLSearchParams({ response_type: 'code', client_id: clientId, scope, state, redirect_uri: redirect, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })}`);
      const code = await back.code;
      const t = await post('/oauth2/token', { client_id: clientId, grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier });
      must(t.ok && t.body.access_token, 'Discord не підтвердив вхід. Спробуйте ще раз.');
      try {
        return await use(t.body);
      } finally {
        await post('/oauth2/token/revoke', { client_id: clientId, token: t.body.access_token, token_type_hint: 'access_token' }).catch(() => {});
      }
    } catch (e) {
      if (e.status) throw e;
      return fail({ cancel: 'Вхід через Discord скасовано.', stop: 'Вхід через Discord не завершено.', port: 'Не вдалося розпочати вхід. Закрийте інші копії застосунку або перезавантажте комп’ютер.' }[e.message] ?? 'Немає зв’язку з Discord. Перевірте інтернет.');
    } finally {
      clearTimeout(timer);
      back?.close();
      if (current === ctl) current = null;
    }
  }

  return {
    channel: () => login('identify webhook.incoming', async (t) => {
      const url = webhookUrl(t.webhook?.url);
      must(url, 'Discord не дав доступу до каналу. Спробуйте ще раз.');
      const me = await request(`${API}/users/@me`, { credentials: 'omit', headers: { Authorization: `Bearer ${t.access_token}` }, signal: AbortSignal.timeout(15000) }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
      return { url, author: clean(me.global_name || me.username, 80), avatar: /^\d+$/.test(me.id ?? '') && /^\w+$/.test(me.avatar ?? '') ? `https://cdn.discordapp.com/avatars/${me.id}/${me.avatar}.png?size=256` : '' };
    }),
    person: (use) => login('identify', (t) => use(t.access_token)),
  };
}

module.exports = { createLogin };
