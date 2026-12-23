// Хто написав ботові: чати й їхні номери (chat_id). Потрібно один раз, щоб звіти про проблеми йшли вам.
// 1. Напишіть своєму ботові в Telegram /start.
// 2. TELEGRAM_BOT_TOKEN=<ключ від @BotFather> node tools/telegram-chat-id.mjs
// 3. Номер свого чату збережіть: npx wrangler secret put TELEGRAM_CHAT_ID
// Ключ бота нікуди, крім api.telegram.org, не йде й не друкується.
const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
if (!token || !/^\d+:[\w-]+$/.test(token)) {
  console.error('Задайте TELEGRAM_BOT_TOKEN — ключ бота від @BotFather (вигляду 123456789:AA…).');
  process.exit(1);
}

let data;
try {
  const r = await fetch(`https://api.telegram.org/bot${token}/getUpdates`, { signal: AbortSignal.timeout(20000) });
  data = await r.json();
} catch {
  console.error('Telegram не відповідає. Перевірте інтернет і спробуйте ще раз.');
  process.exit(1);
}
if (!data?.ok) {
  console.error(`Telegram відмовив: ${data?.description ?? 'невідома помилка'}. Перевірте ключ бота.`);
  if (/webhook/i.test(data?.description ?? '')) console.error('У бота ввімкнено вебхук: вимкніть його (deleteWebhook) або дізнайтеся номер чату іншим способом.');
  process.exit(1);
}

const chats = new Map();
for (const u of data.result ?? []) {
  const chat = (u.message ?? u.edited_message ?? u.channel_post ?? u.my_chat_member ?? u.callback_query?.message)?.chat;
  if (!chat) continue;
  const name = chat.title ?? [chat.first_name, chat.last_name].filter(Boolean).join(' ');
  if (!chats.has(chat.id)) chats.set(chat.id, `${chat.id}\t${chat.type}\t${name}${chat.username ? ` (@${chat.username})` : ''}`);
}
if (!chats.size) {
  console.log('Ботові ще ніхто не писав. Відкрийте його в Telegram, натисніть «Start» (або напишіть /start) і запустіть знову.');
  process.exit(0);
}
console.log('chat_id\tвид\tхто');
for (const line of chats.values()) console.log(line);
console.log('\nСвій номер збережіть на сервері: npx wrangler secret put TELEGRAM_CHAT_ID');
