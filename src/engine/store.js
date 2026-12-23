// Дані застосунку: один JSON-файл на цьому комп’ютері. Запис — через тимчасовий файл, попередня версія лишається як .bak,
// тож збій живлення чи пошкоджений файл не знищують роботу. Зображення (підписи, печатки, штампи) лежать поруч окремими
// файлами в теці assets: їх записано один раз, а JSON зберігає лише ключ і вид.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { uid, must, UserError } = require('./util');
const { cleanLayout } = require('./layout');
const { valid: trashed } = require('./trash');
const { reviveKf } = require('./kf');
const { SIDES, MINISTRIES } = require('./positions');

const PHRASE = 'на Державному порталі штату NG';
const LISTS = ['people', 'cases', 'pcases', 'docs', 'drafts', 'stamps', 'targets', 'jobs', 'favs', 'outside', 'trash', 'kfs'];
const JOB = ['wait', 'sending', 'failed', 'missed', 'remind'];
const IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
// PDF — лише матеріали кейс-файлів
const PDF = /^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/;
const isFile = (v) => IMAGE.test(v) || PDF.test(v);
const ID = /^[\w:-]{1,40}$/;
// Ключ зображення — початок SHA-256 його data URL; лише такий ключ стає іменем файлу
const KEY = /^[0-9a-f]{16}$/;
const EXT = { png: 'png', jpeg: 'jpg', webp: 'webp', pdf: 'pdf' };

// Інші персонажі в органі: профіль без «активного» місця, перемикаються в налаштуваннях
const CAST_MAX = 10;
const imageKey = (v) => (typeof v === 'string' && v && v.length <= 200 ? v : null);
// Лише відомі поля: зайве з файлу (наприклад, id) не потрапляє в профіль
const personOf = (side, p) => {
  const position = SIDES[side].positions.includes(p?.position) ? p.position : SIDES[side].positions[0];
  return {
    name: typeof p?.name === 'string' ? p.name.replace(/\s+/g, ' ').trim().slice(0, 60) : '',
    passport: typeof p?.passport === 'string' ? p.passport.slice(0, 20) : '',
    position, ministry: position === 'dep_min' && typeof p?.ministry === 'string' && Object.hasOwn(MINISTRIES, p.ministry) ? p.ministry : null,
    signature: imageKey(p?.signature), seal: imageKey(p?.seal),
  };
};
const cast = (saved) => Object.fromEntries(Object.keys(SIDES).map((k) => {
  const seen = new Set();
  const list = (Array.isArray(saved?.[k]) ? saved[k] : [])
    .filter((p) => isObject(p) && typeof p.id === 'string' && ID.test(p.id) && !seen.has(p.id) && seen.add(p.id) && SIDES[k].positions.includes(p.position))
    .map((p) => ({ id: p.id, ...personOf(k, p) }))
    .filter((p) => p.name)
    .slice(0, CAST_MAX);
  return [k, list];
}));
const profiles = (saved) => Object.fromEntries(Object.keys(SIDES).map((k) => [k, personOf(k, isObject(saved?.[k]) ? saved[k] : {})]));
const blank = () => ({
  v: 1,
  secret: crypto.randomBytes(16).toString('hex'),
  settings: { side: null, phrase: PHRASE, verify: true, exportDir: '', autostart: false, profiles: profiles(), cast: cast() },
  // Вхід у бібліотеку зразків, зашифрований
  library: '',
  // Пакет правил, як його підписав власник (див. engine/rules.js): працює й без інтернету; off — id пакета, від якого відмовилися
  rules: { pack: '', sig: '', at: 0, off: '' },
  counters: {}, numbering: {}, layouts: {}, assets: {}, ...Object.fromEntries(LISTS.map((k) => [k, []])),
});

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** Дані з файлу чи резервної копії: чуже й пошкоджене відкидається, нестача доповнюється. */
function revive(raw) {
  must(isObject(raw) && raw.v === 1 && isObject(raw.settings), 'Це не файл даних «Феміди NG».');
  const base = blank();
  const out = { ...base, secret: typeof raw.secret === 'string' && raw.secret ? raw.secret : base.secret };
  for (const k of LISTS) out[k] = Array.isArray(raw[k]) ? raw[k].filter((x) => isObject(x) && typeof x.id === 'string' && ID.test(x.id)) : [];
  out.counters = Object.fromEntries(Object.entries(isObject(raw.counters) ? raw.counters : {}).filter(([, n]) => Number.isInteger(n) && n >= 0));
  out.numbering = Object.fromEntries(Object.entries(isObject(raw.numbering) ? raw.numbering : {}).filter(([, r]) => isObject(r) && typeof r.pre === 'string' && typeof r.post === 'string' && Number.isInteger(r.width) && r.width > 0 && r.width < 10));
  // Старий формат — data URL у самому JSON, новий — лише вид файлу (png | jpeg | webp)
  out.assets = Object.fromEntries(Object.entries(isObject(raw.assets) ? raw.assets : {}).filter(([k, v]) => typeof v === 'string' && (isFile(v) || (Object.hasOwn(EXT, v) && KEY.test(k)))));
  out.docs = out.docs.filter((d) => Array.isArray(d.body) && Array.isArray(d.heading) && typeof d.regNo === 'string');
  out.targets = out.targets.filter((t) => ['webhook', 'discord', 'forum'].includes(t.kind) && typeof t.name === 'string' && Array.isArray(t.types));
  out.jobs = out.jobs.filter((j) => Number.isFinite(j.at) && JOB.includes(j.state) && typeof j.text === 'string');
  // Документи інших посадових осіб: лише записи з органом, подією, ім’ям і датою
  out.outside = out.outside.filter((o) => Object.hasOwn(SIDES, o.side ?? '') && typeof o.kind === 'string' && typeof o.name === 'string' && o.name && Number.isFinite(o.date));
  out.favs = out.favs.filter((f) => typeof f.type === 'string' && typeof f.title === 'string' && isObject(f.payload));
  out.trash = out.trash.filter(trashed);
  out.kfs = out.kfs.filter((k) => Object.hasOwn(SIDES, k.side ?? '')).map(reviveKf).filter(Boolean);
  out.library = typeof raw.library === 'string' ? raw.library : '';
  const r = isObject(raw.rules) ? raw.rules : {};
  out.rules = { pack: typeof r.pack === 'string' ? r.pack : '', sig: typeof r.sig === 'string' ? r.sig : '', at: Number.isFinite(r.at) ? r.at : 0, off: typeof r.off === 'string' ? r.off : '' };
  out.layouts = Object.fromEntries(Object.entries(isObject(raw.layouts) ? raw.layouts : {}).map(([k, v]) => [k, cleanLayout(v)]).filter(([, v]) => v));
  const s = raw.settings;
  out.settings = {
    side: Object.hasOwn(SIDES, s.side ?? '') ? s.side : null,
    phrase: typeof s.phrase === 'string' ? s.phrase : PHRASE, verify: s.verify !== false, exportDir: typeof s.exportDir === 'string' ? s.exportDir : '', autostart: s.autostart === true,
    profiles: profiles(s.profiles), cast: cast(s.cast),
  };
  return out;
}

/** Записати файл повністю або ніяк: тимчасовий файл, fsync, перейменування. */
function writeAtomic(file, buf) {
  const tmp = `${file}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeFileSync(fd, buf); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}

const typeOf = (dataUrl) => dataUrl.slice(dataUrl.indexOf('/') + 1, dataUrl.indexOf(';'));
const prefix = (type) => `data:${type === 'pdf' ? 'application' : 'image'}/${type};base64,`;

class Store {
  /** file = null — лише в пам’яті (тести). */
  constructor(file = null) {
    this.file = file;
    this.dir = file && path.join(path.dirname(file), 'assets');
    this.restored = false;
    // Що сталося під час запуску: '' | 'bak' (відкрито попередню версію) | 'broken' (обидва файли пошкоджено)
    this.health = '';
    // Зображення в пам’яті: ключ → data URL (null — файлу немає)
    this.blobs = new Map();
    // Зображення, яких ще немає на диску: у JSON вони лишаються вбудованими, тож нічого не губиться
    this.unsaved = new Set();
    this.data = this.load();
  }

  load() {
    if (!this.file) return blank();
    const found = [this.file, `${this.file}.bak`].filter((f) => fs.existsSync(f));
    for (const f of found) {
      try {
        const data = this.adopt(revive(JSON.parse(fs.readFileSync(f, 'utf8'))));
        this.restored = f !== this.file;
        // Лише коли основний файл справді був, але не відкрився
        this.health = this.restored && found.includes(this.file) ? 'bak' : '';
        return data;
      } catch { /* пошкоджений файл — пробуємо попередню версію */ }
    }
    if (found.length) this.health = 'broken';
    // Обидва файли нечитабельні: відкладаємо їх, а не перезаписуємо
    for (const f of found) { try { fs.renameSync(f, `${f}.broken-${Date.now()}`); } catch { /* лишається на місці */ } }
    return blank();
  }

  /** Вбудовані зображення (старий формат, резервна копія) — у пам’ять і одразу у файли; у JSON лишається вид. */
  adopt(data) {
    this.blobs.clear();
    this.unsaved.clear();
    for (const [id, v] of Object.entries(data.assets)) {
      if (!isFile(v)) continue;
      this.blobs.set(id, v);
      this.unsaved.add(id);
      data.assets[id] = typeOf(v);
    }
    this.flush();
    return data;
  }

  path(id, type) { return path.join(this.dir, `${id}.${EXT[type]}`); }

  /** Записує на диск зображення, яких там ще немає. Невдача не страшна: вони збережуться всередині JSON. */
  flush() {
    if (!this.file) return;
    for (const id of this.unsaved) {
      if (!KEY.test(id)) continue;
      try {
        const url = this.blobs.get(id);
        const buf = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
        const file = this.path(id, typeOf(url));
        // Ключ — за вмістом, тож однаковий файл переписувати не треба; інший (обірваний запис) — замінюємо
        let same = false;
        try { same = fs.readFileSync(file).equals(buf); } catch { /* файлу ще немає */ }
        if (!same) { fs.mkdirSync(this.dir, { recursive: true }); writeAtomic(file, buf); }
        this.unsaved.delete(id);
      } catch { /* лишається в JSON до наступного запису */ }
    }
  }

  save() {
    if (!this.file) return;
    // Спершу файли зображень, потім JSON, що на них посилається
    this.flush();
    const assets = { ...this.data.assets };
    for (const id of this.unsaved) if (this.blobs.get(id)) assets[id] = this.blobs.get(id);
    const tmp = `${this.file}.tmp`;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const fd = fs.openSync(tmp, 'w');
    try { fs.writeFileSync(fd, JSON.stringify({ ...this.data, assets })); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    // Після відновлення з .bak основний файл пошкоджений — справну копію ним не затираємо
    if (!this.restored && fs.existsSync(this.file)) fs.copyFileSync(this.file, `${this.file}.bak`);
    fs.renameSync(tmp, this.file);
    this.restored = false;
  }

  replace(raw) {
    const data = revive(raw);
    // Зображення, які вже є лише в пам’яті (копія без вбудованих зображень), не губимо
    const known = [...this.blobs].filter(([id, url]) => url && (!this.file || this.unsaved.has(id)));
    this.data = this.adopt(data);
    for (const [id, url] of known) if (!this.blobs.has(id) && data.assets[id] === typeOf(url)) { this.blobs.set(id, url); this.unsaved.add(id); }
    this.save();
  }

  /** Усі дані з вбудованими зображеннями — для резервної копії: один файл, який відкриють і старіші версії. */
  full() {
    const assets = {};
    for (const id of Object.keys(this.data.assets)) {
      const { url, busy } = this.read(id);
      // Неповна копія виглядала б справною, тож краще не зберігати її зовсім
      if (busy) throw new UserError(`Не вдалося прочитати зображення ${id} з теки assets, спробуйте ще раз. Якщо не допомагає — закрийте програми, які можуть тримати файли застосунку.`);
      if (url) assets[id] = url;
    }
    return { ...this.data, assets };
  }

  list(name) { return this.data[name] ?? []; }
  get(name, id) { return this.list(name).find((x) => x.id === id) ?? null; }
  insert(name, row) {
    const item = { id: uid(), createdAt: Date.now(), ...row };
    this.data[name].push(item);
    return item;
  }
  remove(name, id) { this.data[name] = this.list(name).filter((x) => x.id !== id); }

  /** Зображення зберігається один раз — за вмістом; у документах лише ключ. Файл записується одразу, JSON — під час save(). */
  asset(dataUrl) {
    must(typeof dataUrl === 'string' && dataUrl.length < 6e6 && IMAGE.test(dataUrl), 'Потрібне зображення PNG, JPG або WEBP.');
    return this.keep(dataUrl);
  }

  /** PDF для кейс-файлу: до 5,5 МБ (більший файл Rust не віддасть під час запуску). */
  pdf(dataUrl) {
    must(typeof dataUrl === 'string' && dataUrl.length < 7.5e6 && PDF.test(dataUrl), 'Потрібен файл PDF до 5,5 МБ.');
    return this.keep(dataUrl);
  }

  /** Файли, на які ніщо не посилається, не йдуть у копії. На диску вони лишаються: попередня версія даних (.bak) може їх згадувати. */
  sweep() {
    const { assets, ...rest } = this.data;
    const text = JSON.stringify(rest);
    for (const id of Object.keys(assets)) if (!text.includes(id)) delete assets[id];
  }

  keep(dataUrl) {
    const id = crypto.createHash('sha256').update(dataUrl).digest('hex').slice(0, 16);
    if (!this.blobs.get(id)) { this.blobs.set(id, dataUrl); this.unsaved.add(id); this.flush(); }
    this.data.assets[id] = typeOf(dataUrl);
    return id;
  }

  /** data URL зображення: з пам’яті, а вперше — з файлу. Немає файлу — null, як і для невідомого ключа. */
  image(id) { return this.read(id).url; }

  /**
   * { url, busy }: busy — файл є, але прочитати не вдалося (зайнятий, немає доступу). Тоді null не запам’ятовується:
   * наступного разу спробуємо знову. Відсутній файл (ENOENT) запам’ятовується як null.
   */
  read(id) {
    if (!id || typeof id !== 'string') return { url: null, busy: false };
    if (this.blobs.has(id)) return { url: this.blobs.get(id), busy: false };
    if (!this.file || !KEY.test(id)) return { url: null, busy: false };
    // Вид відомий з JSON; якщо ключ загубився (наприклад, файл даних зберегла старіша версія), шукаємо файл будь-якого виду
    const known = this.data.assets[id];
    let url = null;
    let busy = false;
    for (const type of known ? [known] : Object.keys(EXT)) {
      try {
        const buf = fs.readFileSync(this.path(id, type));
        if (!buf.length) continue;
        url = `${prefix(type)}${buf.toString('base64')}`;
        this.data.assets[id] = type;
        break;
      } catch (e) {
        if (e?.code !== 'ENOENT') busy = true;
      }
    }
    if (url || !busy) this.blobs.set(id, url);
    return { url, busy: !url && busy };
  }
}

module.exports = { Store, PHRASE, CAST_MAX, revive };
