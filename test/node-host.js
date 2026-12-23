// Команди Rust для перевірок ядра на Node: справжні файли, решта — записується
const fs = require('fs');
const path = require('path');

function nodeHost() {
  const sys = { opened: [], clipboard: {}, saves: [], opens: [] };
  const host = {
    write: async (p, data) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); },
    read: async (p) => fs.readFileSync(p, 'utf8'),
    readBytes: async (p) => fs.readFileSync(p),
    exists: async (p) => fs.existsSync(p),
    mkdir: async (p) => { fs.mkdirSync(p, { recursive: true }); },
    remove: async (p) => { fs.rmSync(p, { recursive: true, force: true }); },
    openUrl: async (url) => { sys.opened.push(url); },
    clipText: async (text) => { sys.clipboard.text = text; },
    // Діалоги «Зберегти» й «Відкрити»: наступна відповідь із черги, порожньо — людина скасувала
    save: async () => sys.saves.shift() ?? null,
    open: async () => sys.opens.shift() ?? null,
  };
  return { host, sys };
}

const box = { lock: (t) => `x${t}`, open: (t) => String(t).slice(1) };

module.exports = { nodeHost, box };
