// Buffer як у Node — для коду ядра, спільного з тестами
import { Buffer } from 'buffer';

// Пакет buffer не знає кодування base64url (Node знає): ним користується вхід через Discord (PKCE)
const toString = Buffer.prototype.toString;
Buffer.prototype.toString = function (enc, ...rest) {
  if (String(enc).toLowerCase() !== 'base64url') return toString.call(this, enc, ...rest);
  return toString.call(this, 'base64', ...rest).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const from = Buffer.from;
Buffer.from = function (value, enc, ...rest) {
  if (typeof value === 'string' && String(enc).toLowerCase() === 'base64url') return from.call(this, value.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  return from.call(this, value, enc, ...rest);
};

export { Buffer };
