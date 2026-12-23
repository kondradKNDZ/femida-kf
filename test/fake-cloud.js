// Сервер бібліотеки для перевірок: справжній код із server/, база в пам’яті замість D1, вигадані Discord, Telegram і Claude.
/** review(зразок) → { verdict, reason }. Ключ доступу Discord «token-<id>-name» означає людину з цим id. Звіти про проблеми — у telegram.sent. */
async function fakeCloud(review) {
  const { handle, tidy } = await import('../server/src/library.js');
  const { d1, fakeTelegram } = await import('../server/test/fake.js');
  const telegram = fakeTelegram();
  const env = {
    DB: d1(), SESSION_KEY: 'test', OWNER_ID: '1', DISCORD_CLIENT_ID: '9', DISCORD_API: 'http://discord.test', TELEGRAM_API: telegram.api, TELEGRAM_BOT_TOKEN: '1:test', TELEGRAM_CHAT_ID: '42',
  };
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith(telegram.api)) return telegram.answer(url, init);
    if (!String(url).startsWith(env.DISCORD_API)) return real(url, init);
    const m = init.headers.Authorization.match(/^Bearer token-(\d+)-(\w+)$/);
    return m ? Response.json({ application: { id: m[1] === '666' ? 'чужий' : '9' }, user: { id: m[1], username: m[2] } }) : new Response('{}', { status: 401 });
  };
  return { env, telegram, handle: (req) => handle(req, env, review), tidy: () => tidy(env, review), stop: () => { globalThis.fetch = real; } };
}

module.exports = { fakeCloud };
