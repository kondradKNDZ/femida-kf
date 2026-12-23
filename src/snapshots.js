// Автоматичні копії на цьому комп’ютері: раз на день і перед кожним відновленням. Лежать у теці backups поруч із даними,
// тож помилкове відновлення чи пошкоджений файл не забирають роботу. У мережу нічого не йде.
const path = require('path');
const crypto = require('crypto');
const { must, now, day, uid } = require('./engine/util');

// Скільки копій кожного виду лишається
const KEEP = { daily: 10, before: 5 };
const FILE = /^femida-[\w-]{1,60}\.json$/;

function createSnapshots({ store, host, dir }) {
  const index = path.join(dir, 'index.json');
  let queue = Promise.resolve();
  // Дії йдуть одна за одною: дві одночасні загубили б запис у переліку
  const inTurn = (work) => {
    const r = queue.then(work);
    queue = r.catch(() => {});
    return r;
  };

  const read = async () => {
    // Перелік є, але не читається (зайнятий) — це помилка, а не порожній перелік: інакше він перезаписався б
    if (!(await host.exists(index))) return [];
    const text = await host.read(index);
    try {
      const { items } = JSON.parse(text);
      return items.filter((x) => FILE.test(x?.file) && typeof x.id === 'string' && Number.isFinite(x.at) && Object.hasOwn(KEEP, x.kind));
    } catch { return []; }
  };
  const write = (items) => host.write(index, JSON.stringify({ v: 1, items }), true);

  const empty = () => !['docs', 'drafts', 'people', 'cases', 'pcases', 'stamps', 'targets', 'outside', 'favs', 'trash', 'kfs'].some((k) => store.list(k).length)
    && !Object.values(store.data.settings.profiles).some((p) => p.name);
  /** Усі дані одним рядком. Зображення, яке зараз не прочитати, не зупиняє копію: документи важливіші. */
  const pack = () => {
    let data;
    try { data = store.full(); } catch { data = store.data; }
    // Матеріали кейс-файлів важкі, а копій — до 15: тут лишається посилання, самі файли лежать у теці assets і не стираються
    if (store.file && data !== store.data) {
      for (const k of [...store.list('kfs'), ...store.list('trash').filter((t) => t.list === 'kfs').map((t) => t.row)]) {
        for (const { asset } of k.items) if (asset && data.assets[asset] && !store.unsaved.has(asset)) data.assets[asset] = store.data.assets[asset];
      }
    }
    return JSON.stringify(data);
  };

  async function take(kind) {
    if (empty()) return null;
    const items = await read();
    const at = now();
    if (kind === 'daily' && items.some((x) => x.kind === 'daily' && day(x.at) === day(at))) return null;
    const text = pack();
    const hash = crypto.createHash('sha256').update(text).digest('hex');
    // Нічого не змінилося — ще одна така сама копія лише витіснила б старішу
    if (items.some((x) => x.kind === kind && x.hash === hash)) return null;
    const id = uid();
    const item = { id, file: `femida-${kind}-${day(at).split('.').reverse().join('-')}-${id}.json`, at, kind, hash, docs: store.list('docs').length, people: store.list('people').length };
    await host.write(path.join(dir, item.file), text, true);
    const mine = [...items.filter((x) => x.kind === kind), item].sort((a, b) => b.at - a.at);
    const old = mine.slice(KEEP[kind]);
    await write([...items, item].filter((x) => !old.includes(x)));
    for (const x of old) await host.remove(path.join(dir, x.file)).catch(() => { /* зайнятий файл лишиться */ });
    return item;
  }

  return {
    /** Щоденна копія: лише перший раз за день. */
    daily: () => inTurn(() => take('daily')),
    /** Перед заміною всіх даних. */
    before: () => inTurn(() => take('before')),
    list: () => inTurn(async () => (await read()).sort((a, b) => b.at - a.at).map(({ id, at, kind, docs, people }) => ({ id, at, kind, docs, people }))),
    open: (id) => inTurn(async () => {
      const item = (await read()).find((x) => x.id === id);
      must(item, 'Цієї копії вже немає.');
      const file = path.join(dir, item.file);
      must(await host.exists(file), 'Файлу цієї копії немає на диску.');
      try { return JSON.parse(await host.read(file)); } catch { return must(false, 'Файл цієї копії пошкоджено. Оберіть іншу.'); }
    }),
  };
}

module.exports = { createSnapshots, KEEP };
