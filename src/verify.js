// Підпис оновлення. Установник нової версії ставиться, лише якщо його підписано ключем власника (minisign / Tauri).
// Відкритий ключ вбудовано тут, закритий є тільки в секретах GitHub. Хто підмінить файли випуску, не підробить підпису.
const crypto = require('crypto');

// minisign public key: B448A872C46C085B (закритий — у власника й у секреті GitHub UPDATE_SIGNING_KEY)
const UPDATE_KEY = 'RWRbCGzEcqhItIrSt7cSWxIJ5wReUXSsliZwki81ykefg27jxEE4/TC+';

const b64 = (s) => Buffer.from(String(s).trim(), 'base64');

function publicKey(text) {
  const raw = b64(text);
  if (raw.length !== 42 || raw.subarray(0, 2).toString() !== 'Ed') return null;
  const x = raw.subarray(10).toString('base64url');
  return { id: raw.subarray(2, 10), key: crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' }) };
}

/**
 * file — вміст установника; sig — файл .sig з випуску (base64 тексту minisign, як його дає `tauri signer sign`) або сам текст.
 * → true, лише якщо підпис справжній і зроблений цим ключем.
 */
function verify(file, sig, keyText = UPDATE_KEY) {
  try {
    const pub = publicKey(keyText);
    if (!pub) return false;
    let text = String(sig).trim();
    if (!text.startsWith('untrusted comment:')) text = b64(text).toString('utf8');
    const lines = text.split(/\r?\n/);
    if (lines.length < 4 || !lines[2].startsWith('trusted comment: ')) return false;
    const s = b64(lines[1]);
    if (s.length !== 74 || !s.subarray(2, 10).equals(pub.id)) return false;
    const alg = s.subarray(0, 2).toString();
    const msg = alg === 'ED' ? crypto.createHash('blake2b512').update(file).digest() : alg === 'Ed' ? file : null;
    if (!msg) return false;
    const signature = s.subarray(10);
    if (!crypto.verify(null, msg, pub.key, signature)) return false;
    // Довірений коментар (час і назва файлу) теж підписано
    const trusted = Buffer.from(lines[2].slice('trusted comment: '.length));
    return crypto.verify(null, Buffer.concat([signature, trusted]), pub.key, b64(lines[3]));
  } catch {
    return false;
  }
}

module.exports = { verify, UPDATE_KEY };
