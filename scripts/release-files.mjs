// Файли для оновлювачів: latest.json (Tauri, версії 2.x) і latest.yml (electron-updater, версії 1.x).
// Перед цим перевіряє підпис установника тим самим ключем, що вбудований у застосунок.
// node scripts/release-files.mjs <версія> <установник.exe> <що нового.md> [macOS .app.tar.gz]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { verify } = require('../src/verify.js');
const [version, file, notesFile, macFile] = process.argv.slice(2);
const name = path.basename(file);
const buf = fs.readFileSync(file);
const sig = fs.readFileSync(`${file}.sig`, 'utf8').trim();
if (!verify(buf, sig)) {
  console.error('Підпис установника не проходить перевірку вбудованим ключем');
  process.exit(1);
}
const url = `https://github.com/XomyakDru/ng-femida/releases/download/v${version}/${encodeURIComponent(name)}`;
const date = new Date().toISOString();
const notes = notesFile && fs.existsSync(notesFile) ? fs.readFileSync(notesFile, 'utf8').trim() : '';
const dir = path.dirname(file);
const platforms = { 'windows-x86_64': { signature: sig, url } };
// macOS: один архів для Apple Silicon та Intel
if (macFile) {
  const macSig = fs.readFileSync(`${macFile}.sig`, 'utf8').trim();
  if (!verify(fs.readFileSync(macFile), macSig)) {
    console.error('Підпис архіву для macOS не проходить перевірку вбудованим ключем');
    process.exit(1);
  }
  const macUrl = `https://github.com/XomyakDru/ng-femida/releases/download/v${version}/${encodeURIComponent(path.basename(macFile))}`;
  platforms['darwin-aarch64'] = { signature: macSig, url: macUrl };
  platforms['darwin-x86_64'] = { signature: macSig, url: macUrl };
}
fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify({ version, notes, pub_date: date, platforms }, null, 2));
const sha512 = crypto.createHash('sha512').update(buf).digest('base64');
fs.writeFileSync(path.join(dir, 'latest.yml'), [
  `version: ${version}`, 'files:', `  - url: ${name}`, `    sha512: ${sha512}`, `    size: ${buf.length}`, `path: ${name}`, `sha512: ${sha512}`, `releaseDate: '${date}'`, '',
].join('\n'));
console.log(`latest.json і latest.yml для ${name}`);
