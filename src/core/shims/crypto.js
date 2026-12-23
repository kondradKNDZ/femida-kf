// Те з модуля crypto Node, чим користується ядро, — синхронно, на перевірених бібліотеках @noble.
import { sha256 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';
import { ed25519 } from '@noble/curves/ed25519.js';
import { Buffer } from 'buffer';

const bytes = (v) => (typeof v === 'string' ? new TextEncoder().encode(v) : new Uint8Array(v));
const out = (u8, enc) => (enc ? Buffer.from(u8).toString(enc) : Buffer.from(u8));
const ALGO = (name) => { if (String(name).toLowerCase() !== 'sha256') throw new Error(`crypto: ${name} не підтримано`); };

export function randomBytes(n) {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return Buffer.from(b);
}

export function createHash(name) {
  ALGO(name);
  const h = sha256.create();
  return { update(v) { h.update(bytes(v)); return this; }, digest: (enc) => out(h.digest(), enc) };
}

export function createHmac(name, key) {
  ALGO(name);
  const h = hmac.create(sha256, bytes(key));
  return { update(v) { h.update(bytes(v)); return this; }, digest: (enc) => out(h.digest(), enc) };
}

// Відкритий ключ Ed25519 у DER (SPKI): останні 32 байти — сам ключ
export function createPublicKey({ key }) {
  const der = bytes(key);
  if (der.length !== 44) throw new Error('crypto: потрібен ключ Ed25519');
  return { ed25519: der.slice(12) };
}

export function verify(_algo, data, pub, sig) {
  try { return ed25519.verify(bytes(sig), bytes(data), pub.ed25519); } catch { return false; }
}

export function sign() { throw new Error('crypto.sign недоступний у застосунку'); }

export default { randomBytes, createHash, createHmac, createPublicKey, verify, sign };
