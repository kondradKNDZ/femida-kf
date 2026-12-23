// Файл переносу на інший комп’ютер: копія даних, зашифрована паролем людини (PBKDF2-SHA256 → AES-256-GCM).
// Без пароля файл нічого не розкриває; з паролем його відкриває лише «Феміда NG». Хмари немає: файл людина переносить сама.
const { must, UserError } = require('./util');

const KIND = 'femida-transfer';
const ITER = 600000;
const MIN = 6;
const subtle = () => {
  must(globalThis.crypto?.subtle, 'Шифрування недоступне на цьому комп’ютері.');
  return globalThis.crypto.subtle;
};
// Кирилиця, набрана по-різному, дає той самий ключ
const norm = (password) => String(password).normalize('NFC');
const b64 = (u8) => Buffer.from(u8).toString('base64');
const u8 = (s) => new Uint8Array(Buffer.from(String(s), 'base64'));

async function keyOf(password, salt, iter) {
  const base = await subtle().importKey('raw', new TextEncoder().encode(norm(password)), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Дані → текст файлу. */
async function seal(data, password) {
  must(String(password ?? '').length >= MIN, `Пароль — щонайменше ${MIN} знаків.`);
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await keyOf(password, salt, ITER);
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(KIND) }, key, new TextEncoder().encode(JSON.stringify(data))));
  return JSON.stringify({ kind: KIND, v: 1, kdf: 'PBKDF2-SHA256', iter: ITER, salt: b64(salt), iv: b64(iv), data: b64(ct) });
}

/** Чи це зашифрований файл переносу (а не звичайна копія). */
const isSealed = (raw) => Boolean(raw) && typeof raw === 'object' && raw.kind === KIND;

/** Текст файлу (уже розібраний JSON) + пароль → дані. */
async function unseal(raw, password) {
  must(isSealed(raw) && raw.v === 1, 'Це не файл переносу «Феміди NG».');
  const iter = Number.isInteger(raw.iter) && raw.iter >= 100000 && raw.iter <= 2000000 ? raw.iter : null;
  must(iter, 'Файл переносу пошкоджено.');
  const key = await keyOf(password, u8(raw.salt), iter);
  let plain;
  try {
    plain = await subtle().decrypt({ name: 'AES-GCM', iv: u8(raw.iv), additionalData: new TextEncoder().encode(KIND) }, key, u8(raw.data));
  } catch {
    throw new UserError('Неправильний пароль або файл пошкоджено.');
  }
  try {
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new UserError('Файл переносу пошкоджено.');
  }
}

module.exports = { seal, unseal, isSealed, MIN };
