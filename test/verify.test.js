// Підпис оновлення: справжній приймається, будь-яка зміна файлу чи підпису — ні
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { verify, UPDATE_KEY } = require('../src/verify');

// Тестовий ключ: ним підписано fixtures/update.bin (закритого ключа немає ніде)
const KEY = 'RWTLY4q41dMVw/TlGvDeXB/+hEqaOX6OEB8WGU+uNFGAAMZ7wsGWSVFb';

const file = fs.readFileSync(path.join(__dirname, 'fixtures', 'update.bin'));
const sig = fs.readFileSync(path.join(__dirname, 'fixtures', 'update.bin.sig'), 'utf8');

test('підпис власника приймається, і в base64, і текстом', () => {
  assert.equal(verify(file, sig, KEY), true);
  assert.equal(verify(file, Buffer.from(sig, 'base64').toString(), KEY), true);
  // Вбудований ключ власника чужого підпису не приймає
  assert.equal(verify(file, sig), false);
  assert.match(UPDATE_KEY, /^RW[A-Za-z0-9+/]{54}$/);
});

test('змінений файл, коментар чи чужий ключ — відмова', () => {
  const bad = Buffer.from(file); bad[100] ^= 1;
  assert.equal(verify(bad, sig, KEY), false);
  assert.equal(verify(file, Buffer.from(sig, 'base64').toString().replace('file:', 'file:x'), KEY), false);
  assert.equal(verify(file, sig, 'RWQf6LRCGA9i53mlYecO4IzT51TGPpvWucNSCh1CBM0QTaLn73Y7GFO3'), false);
  assert.equal(verify(file, ''), false);
  assert.equal(verify(file, 'сміття'), false);
});
