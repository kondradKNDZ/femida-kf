// Дії, які може викликати інтерфейс. Усе виконується на цьому комп’ютері.
// host — файли, мережа й система (Rust, src-tauri/src/host.rs); info — шляхи, версія, система.
const path = require('path');
const { Docs, GAP } = require('./engine/docs');
const { BY_KEY } = require('./engine/doctypes');
const { Court, KINDS, STATUS, FROM, PSTATUS, PTERM, parseIndictment } = require('./engine/court');
const { POS, MINISTRIES, SIDES } = require('./engine/positions');
const { must, fail, clean, normPassport, PASSPORT_RE, now, when, day, scrub, LONG, uid } = require('./engine/util');
const { CAST_MAX, revive } = require('./engine/store');
const { seal, unseal, isSealed, MIN: TRANSFER_MIN } = require('./engine/transfer');
const { sample, sampleFields, hide, citizens } = require('./engine/sample');
const { describe, docsAs, offer } = require('./engine/shelf');
const { Targets, discordApp } = require('./engine/targets');
const { buildRegistry, stateText } = require('./engine/registry');
const { normalizeOutside, fromTable, sameAs, HEAD: OUTSIDE_HEAD, EXAMPLE: OUTSIDE_EXAMPLE } = require('./engine/outside');
const { pairs } = require('./engine/similar');
const { toCsv, parseCsv } = require('./engine/csv');
const { createSender } = require('./sender');
const { createLogin } = require('./discord');
const { createLibrary } = require('./library');
const { sendProblem } = require('./problem');
const { createRules } = require('./rules');
const { Scheduler } = require('./scheduler');
const { Trash } = require('./engine/trash');
const { CaseFiles } = require('./engine/kf');
const casefile = require('./casefile');
const { createSnapshots } = require('./snapshots');
const { discordClientId, libraryUrl } = require('../package.json');

// Назви посад може змінити пакет правил, тож список складається щоразу
const meta = () => ({
  positions: Object.entries(POS).map(([k, p]) => ({ k, title: p.title })), ministries: Object.entries(MINISTRIES).map(([k, m]) => ({ k, nick: m.nick, name: m.name })),
  sides: SIDES, kinds: KINDS, status: STATUS, from: FROM, pstatus: PSTATUS, pterm: PTERM,
});

const passport = (raw) => {
  const v = normPassport(raw);
  must(!v || PASSPORT_RE.test(v), 'Номер паспорта — лише цифри, від 1 до 7 знаків.');
  return v;
};
/** Ім’я, паспорт і посада персонажа — однаково для профілю й нового персонажа. */
const person = (side, { name, passport: raw, position, ministry }) => {
  must(SIDES[side], 'Оберіть орган.');
  must(SIDES[side].positions.includes(position), 'Оберіть посаду.');
  must(position !== 'dep_min' || MINISTRIES[ministry], 'Оберіть міністерство.');
  const n = clean(name, 60);
  must(n, 'Вкажіть ім’я та прізвище.');
  return { name: n, passport: passport(raw), position, ministry: position === 'dep_min' ? ministry : null };
};
const plain = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const fileName = (s) => String(s).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/[. ]+$/, '').slice(0, 80) || 'Документ';

const b64 = (buf) => Buffer.from(buf).toString('base64');

/** box — шифрування адрес вебхуків і входу (ключем, захищеним обліковим записом Windows). */
function createApi({ store, host, info, box, notify, changed, update = () => '', lastError = () => '', request, rulesKey }) {
  const TMP = path.join(info.temp);
  // Файли для друку й перетягування з минулого запуску
  host.remove(TMP).catch(() => { /* ще відкриті в іншій програмі */ });
  const toPng = async (d) => (await host.render('png', d)).map((x) => Buffer.from(x, 'base64'));
  const toPdf = async (d) => Buffer.from((await host.render('pdf', d))[0], 'base64');
  const targets = new Targets(store, box);
  const sender = createSender(request);
  const login = createLogin({ clientId: discordClientId, request, open: (url) => host.openUrl(url), host });
  const library = createLibrary({
    url: libraryUrl, request, session: { get: () => (store.data.library ? box.open(store.data.library) : ''), set: (v) => { store.data.library = v ? box.lock(v) : ''; store.save(); } },
  });
  const rules = createRules({ store, url: libraryUrl, request, ...(rulesKey === undefined ? {} : { key: rulesKey }) });
  rules.load();
  // Канал, щойно обраний на сторінці Discord: адреса чекає тут, поки людина не збереже місце
  let linked = null;
  const court = new Court(store);
  const docs = new Docs(store, court);
  const trash = new Trash(store, docs);
  const kfs = new CaseFiles(store, docs);
  const snapshots = createSnapshots({ store, host, dir: path.join(info.userData, 'backups') });
  const settings = () => store.data.settings;
  const sideRows = (name) => store.list(name).filter((x) => x.side === settings().side);

  const defaultDir = () => path.join(info.documents, 'Феміда NG');
  const exportDir = async () => {
    const own = settings().exportDir;
    const dir = own && await host.exists(own) ? own : defaultDir();
    await host.mkdir(dir);
    return dir;
  };
  // Номер буває однаковим у різних органів і після нового року: тоді до назви додається дата (а за той самий день — ще й код),
  // щоб файл одного документа не затер файл іншого
  const baseName = (d) => {
    const key = (x) => fileName(x.regNo).toLowerCase();
    const twins = store.list('docs').filter((x) => x.id !== d.id && key(x) === key(d));
    const date = day(d.publishedAt);
    const extra = !twins.length ? '' : ` від ${date}${twins.some((x) => day(x.publishedAt) === date) ? ` ${d.id.slice(0, 4)}` : ''}`;
    const tail = `${extra}${d.status === 'annulled' ? ' (анульовано)' : ''}`;
    return fileName(fileName(d.regNo).slice(0, 80 - tail.length) + tail);
  };
  const printable = (id) => docs.view(id);
  // Однаковий номер в іншому органі не затирає файл: до назви додається орган
  const kfFile = async (k) => {
    const twin = store.list('kfs').some((x) => x.id !== k.id && fileName(x.no).toLowerCase() === fileName(k.no).toLowerCase());
    return path.join(await exportDir(), `${fileName(`Кейс-файл ${k.no}`)}${twin ? ` (${SIDES[k.side].name})` : ''}.pdf`);
  };
  // Останній бланк лишається в пам’яті: копіювання й надсилання в кілька місць не малюють його щоразу
  let last = { key: '', pages: null };
  const png = (d) => {
    const key = JSON.stringify({ ...d, sent: null });
    if (last.key !== key) {
      const pages = toPng(d);
      last = { key, pages };
      pages.catch(() => { if (last.pages === pages) last = { key: '', pages: null }; });
    }
    return last.pages;
  };
  const sheetName = (d, i, n) => `${baseName(d)}${n > 1 ? ` (${i + 1} з ${n})` : ''}.png`;
  const drag = new Map();

  const deliver = async ({ id, target, text, thread }) => {
    const url = targets.webhook(target);
    const { author, avatar } = targets.get(target);
    const d = printable(id);
    const pages = await png(d);
    await sender.send(url, { text: clean(text, 10000), thread: clean(thread, 100), name: author || d.signerName, avatar, files: pages.map((data, i) => ({ name: sheetName(d, i, pages.length), data })) });
    targets.mark(docs.get(id), target);
  };
  const scheduler = new Scheduler(store, { send: (job) => deliver({ ...job, id: job.doc }), notify, changed });

  // ---------- бібліотека ----------
  const post = () => ({ side: settings().side, ...settings().profiles[settings().side] });
  const onShelf = (row) => describe(row, post());
  const favOf = (id) => store.list('favs').find((f) => f.ref === id);
  /** Зразок із сервера або з обраного: лише відомі поля, без чужого. */
  const getSample = async (id) => {
    const fav = favOf(id);
    const { payload, ...row } = fav ? { ...fav, id } : await library.item(id);
    const full = onShelf(row);
    must(full, 'Цей зразок — для новішої версії застосунку. Оновіть її.');
    const clear = sample(full.type, payload);
    must(clear, 'Зразок пошкоджено.');
    return { ...full, payload: clear };
  };
  const SORT = { top: 'popular', new: 'new', useful: 'useful' };
  const byName = (a, b) => a[1].localeCompare(b[1], 'uk');
  /**
   * Сторінка бібліотеки. Вид, форму, час, текст і порядок відбирає сервер; орган — теж, через перелік видів, які той видає.
   * Точна відповідність (форми чистого бланка, дозволені посаді) перевіряється тут, на отриманій сторінці.
   */
  const libraryPage = async ({ after = '', q = '', who = '', form = '', type = '', days = '', sort = 'top' } = {}) => {
    const offered = offer(who, post());
    // Форма чи вид, яких цей орган не видає, скидаються
    const forms = [...new Map(offered.flatMap((x) => x.forms.map((f) => [f.label, f.form])))].sort(byName);
    if (!forms.some(([k]) => k === form)) form = '';
    const kinds = offered.filter((x) => !form || x.forms.some((f) => f.label === form));
    if (!kinds.some((x) => x.type === type)) type = '';
    const types = type ? [type] : who ? kinds.map((x) => x.type) : [];
    const options = { forms, types: kinds.map((x) => [x.type, x.typeName]).sort(byName) };
    const filters = { form, type, sort: SORT[sort] ? sort : 'top' };
    if (who && !types.length) return { items: [], next: '', options, filters };
    const query = { sort: SORT[sort] ?? 'popular', limit: '60' };
    if (after) query.after = String(after);
    if (String(q).trim()) query.q = clean(q, 100);
    if (types.length) query.type = types.join(',');
    if (form) query.label = form;
    if (Number(days) > 0) query.since = String(Date.now() - Number(days) * 864e5);
    // Сторінка, де після точного відбору нічого не лишилося, не показується порожньою: беремо наступну, до 5 поспіль
    let items = [];
    let next = '';
    for (let pages = 0; pages < 5 && !items.length && (pages === 0 || next); pages += 1) {
      if (next) query.after = next;
      const r = await library.list(query);
      next = typeof r.next === 'string' ? r.next : '';
      items = r.items.map(onShelf).filter((x) => x && (!who || (who === 'mine' ? x.mine : x.sides.includes(who)))).map((x) => ({ ...x, fav: Boolean(favOf(x.id)) }));
    }
    return { items, next, options, filters };
  };
  const optionsOf = (payload) => ({ layout: payload.layout, override: payload.override });
  const everyone = () => [
    ...store.list('people'), ...Object.values(settings().profiles), ...Object.values(settings().cast).flat(), ...citizens([store.list('cases'), store.list('pcases')]), ...store.list('docs').map((d) => ({ name: d.signerName })),
    ...store.list('kfs').flatMap((k) => k.suspects),
    // Прибрані з довідника теж не мають потрапити в зразок
    ...store.list('docs').flatMap((d) => Object.values(d.names ?? {})), ...store.list('trash').filter((t) => t.list === 'people').map((t) => t.row),
  ];
  // Помилка для звіту: без імен, пошти, посилань і шляхів
  const scrubError = (text) => scrub(hide(everyone())(String(text ?? '')));
  const problemInfo = () => ({
    version: info.version, os: info.os, error: scrubError(lastError()),
  });

  // ---------- кадровий реєстр і таблиці ----------
  const staff = () => buildRegistry({ docs: sideRows('docs'), people: store.list('people'), me: (side) => settings().profiles[side] ?? null, at: now(), outside: sideRows('outside') });
  // Таблиця з файлу: UTF-8 (Google Таблиці, «CSV UTF-8» в Excel) або windows-1251 (звичайний «CSV» в українському Excel)
  const decode = (buf) => {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1251').decode(buf); }
  };
  // Замінити посилання на людину в усьому, що її згадує: поля документів, чернеток і справ
  const swap = (v, from, to, depth = 0) => {
    if (v === from) return to;
    if (depth > 6 || !v || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map((x) => swap(x, from, to, depth + 1));
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x, from, to, depth + 1)]));
  };
  const TABLES = {
    journal: () => ({
      name: 'Журнал', head: ['Номер', 'Дата', 'Вид документа', 'Назва', 'Підписав', 'Стан', 'Код перевірки', 'Строк', 'Анулювання'],
      rows: sideRows('docs').sort((a, b) => b.publishedAt - a.publishedAt).map((d) => [
        d.regNo, when(d.publishedAt), BY_KEY[d.type]?.title ?? '', d.title, d.signerName, d.status === 'annulled' ? 'анульовано' : 'чинний', d.verify ?? '',
        d.due ? `${d.done ? 'виконано' : 'до'} ${when(d.due)}` : '', d.annul ? `${d.annul.docNo}: ${d.annul.reason}` : '',
      ]),
    }),
    registry: () => ({
      name: 'Кадри', head: ['Ім’я та прізвище', 'Паспорт', 'Посада', 'Стан', 'Чинні догани', 'Бали стягнень', 'Звільнено документом', 'Подій', 'Остання подія', 'Зауваження аудиту'],
      rows: staff().rows.map((r) => [r.name, r.passport, r.position, stateText(r), r.reprimands.map((x) => x.regNo).join(', '), String(r.points).replace('.', ','), r.dismissedBy ?? '', r.events, when(r.last), r.issues]),
    }),
    cases: () => {
      const docNo = (c) => (c.docs ?? []).map((id) => store.get('docs', id)?.regNo).filter(Boolean).join(', ');
      if (settings().side === 'ogp') {
        return {
          name: 'Справи прокуратури', head: ['Номер', 'Назва', 'Від кого', 'Прийнято', 'Стан', 'Документи'],
          rows: store.list('pcases').slice().sort((a, b) => b.createdAt - a.createdAt).map((c) => [c.no, c.title, c.from, when(c.receivedAt), PSTATUS[c.status] ?? '', docNo(c)]),
        };
      }
      return {
        name: 'Судові справи', head: ['Номер', 'Назва', 'Вид', 'Стан', 'Позивач / обвинувач', 'Відповідач / обвинувачений', 'Засідання', 'Суддя', 'Документи'],
        rows: store.list('cases').slice().sort((a, b) => b.createdAt - a.createdAt).map((c) => [
          c.no ?? '', c.title, KINDS[c.kind] ?? '', STATUS[c.status] ?? '', c.plaintiff?.name ?? '', c.defendant?.name ?? '', c.hearing?.at ? when(c.hearing.at) : '', c.judgeName ?? '', docNo(c),
        ]),
      };
    },
  };

  // Файл переносу, що чекає на пароль
  let pending = null;
  const adopt = async (raw) => {
    // Чужий файл відхиляється одразу, а теперішні дані спершу копіюються: відновлення можна скасувати
    revive(raw);
    await snapshots.before();
    // Пакет правил — з сервера, а не з копії: старіший пакет із файлу не замінює новіший
    store.replace({ ...raw, rules: { ...store.data.rules } });
    store.health = '';
    rules.load();
    changed();
    return true;
  };

  const actions = {
    state() {
      const s = settings();
      const profile = (p) => ({ ...p, stdSeal: docs.seal(p.position), signatureImage: store.image(p.signature), sealImage: store.image(p.seal) });
      return {
        meta: meta(), rules: rules.info(), version: info.version, os: /^macos/i.test(info.os ?? '') ? 'macOS' : 'Windows', update: update(), ready: docs.ready(), dataDir: info.userData,
        health: store.health, settings: { ...s, exportDir: s.exportDir || defaultDir(), profiles: Object.fromEntries(Object.entries(s.profiles).map(([k, p]) => [k, profile(p)])) },
        catalogue: s.side ? docs.catalogue() : [], docs: s.side ? docs.list() : [], people: store.list('people'), kfs: s.side ? kfs.list() : [], cases: store.list('cases'), pcases: store.list('pcases'),
        drafts: sideRows('drafts').sort((a, b) => b.updatedAt - a.updatedAt), targets: s.side ? targets.list() : [], jobs: scheduler.list(), discord: Boolean(discordClientId), library: library.on, signedIn: library.signedIn(), layouts: docs.templates(), numbering: docs.ready() ? docs.numbering() : [], numberingIssues: docs.ready() ? docs.numberingIssues() : [], today: docs.ready() ? docs.today() : [], stamps: store.list('stamps').map((x) => ({ id: x.id, name: x.name, image: store.image(x.asset) })),
      };
    },

    // ---------- профіль і налаштування ----------
    setSide({ side }) {
      must(SIDES[side], 'Оберіть орган.');
      settings().side = side;
      store.save();
    },
    saveProfile({ side, ...fields }) {
      Object.assign(settings().profiles[side], person(side, fields));
      settings().side = side;
      store.save();
    },

    // ---------- кілька персонажів в одному органі ----------
    /** Новий персонаж стає поточним, попередній чекає в списку. Журнал і нумерація органу спільні. */
    addCharacter({ side, ...fields }) {
      const fresh = person(side, fields);
      const list = settings().cast[side];
      const cur = settings().profiles[side];
      must(list.length + (cur.name ? 1 : 0) <= CAST_MAX, `Персонажів в одному органі може бути до ${CAST_MAX + 1}.`);
      if (cur.name) list.push({ ...cur, id: uid() });
      settings().profiles[side] = { ...cur, ...fresh, signature: null, seal: null };
      settings().side = side;
      store.save();
    },
    switchCharacter({ side, id }) {
      must(SIDES[side], 'Оберіть орган.');
      const list = settings().cast[side];
      const i = list.findIndex((p) => p.id === id);
      must(i >= 0, 'Такого персонажа вже немає.');
      const { id: _, ...next } = list[i];
      const cur = settings().profiles[side];
      list.splice(i, 1, ...(cur.name ? [{ ...cur, id }] : []));
      settings().profiles[side] = { ...cur, ...next };
      delete settings().profiles[side].id;
      settings().side = side;
      store.save();
    },
    removeCharacter({ side, id }) {
      must(SIDES[side], 'Оберіть орган.');
      const list = settings().cast[side];
      must(list.some((p) => p.id === id), 'Такого персонажа вже немає.');
      settings().cast[side] = list.filter((p) => p.id !== id);
      store.save();
    },
    /** kind: signature | seal; image = null — повернути стандартний вигляд. */
    saveProfileImage({ side, kind, image }) {
      must(SIDES[side] && ['signature', 'seal'].includes(kind), 'Невідоме зображення.');
      settings().profiles[side][kind] = image ? store.asset(image) : null;
      store.save();
    },
    /** «Повернути вбудовані»: пакет правил не діє, доки не прийде новіший. */
    rulesBuiltin: () => rules.builtin(),
    saveSettings({ phrase, verify }) {
      Object.assign(settings(), { phrase: clean(phrase, 120), verify: Boolean(verify) });
      store.save();
    },
    async pickExportDir() {
      const dir = await host.folder('Папка для документів', await exportDir());
      if (!dir) return false;
      settings().exportDir = dir;
      store.save();
      return true;
    },

    // ---------- довідники ----------
    savePerson({ id, name, passport: raw, position, title, ministry }) {
      const n = clean(name, 60);
      must(n, 'Вкажіть ім’я та прізвище.');
      must(POS[position] || position === 'other', 'Оберіть посаду.');
      const own = clean(title, 120);
      must(position !== 'other' || own, 'Вкажіть назву посади.');
      const row = { name: n, passport: passport(raw), position, title: position === 'other' ? own : '', ministry: position === 'dep_min' && MINISTRIES[ministry] ? ministry : null };
      const old = id ? store.get('people', id) : null;
      const p = old ? Object.assign(old, row) : store.insert('people', row);
      store.save();
      return p;
    },
    saveStamp({ name, image }) {
      const s = store.insert('stamps', { name: clean(name, 60) || 'Штамп', asset: store.asset(image) });
      store.save();
      return { id: s.id };
    },
    saveCase: (input) => court.saveCase(plain(input)),
    savePcase: (input) => court.savePcase(plain(input)),
    parseIndictment: ({ text }) => parseIndictment(clean(text, LONG)),
    removeRow({ list, id }) {
      must(['people', 'cases', 'pcases', 'stamps', 'drafts', 'targets', 'kfs'].includes(list), 'Невідомий список.');
      if (list === 'targets') scheduler.forget('target', String(id));
      // Місце публікації має секретну адресу, тож у кошик не йде
      if (list !== 'targets') return { trash: trash.put(list, String(id)) };
      store.remove(list, String(id));
      store.save();
      return null;
    },

    // ---------- кейс-файли ----------
    kf: ({ id }) => kfs.view(id),
    /** from — справа { list: 'cases' | 'pcases', id }: її документи додаються самі; якщо кейс-файл справи вже є — повертається він. */
    createKf: ({ from, docs: ids }) => ({ id: kfs.create({ from: from ?? null, docs: Array.isArray(ids) ? ids : [] }).id }),
    saveKf: ({ id, ...x }) => kfs.save(id, x),
    addKfDocs: ({ id, docs: ids }) => kfs.addDocs(id, Array.isArray(ids) ? ids : []),
    async addKfFile({ id, name, data }) {
      const k = kfs.get(id);
      kfs.room(k);
      if (!String(data).startsWith('data:application/pdf')) { kfs.addFile(id, { kind: 'image', name, asset: store.asset(data) }); return null; }
      const pages = await casefile.inspect(Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'));
      kfs.addFile(id, { kind: 'pdf', name, asset: store.pdf(data), pages });
      return null;
    },
    arrangeKf: ({ id, items }) => kfs.arrange(id, items),
    /** Усі матеріали одним PDF у папку з документами. */
    async makeKf({ id }) {
      const k = structuredClone(kfs.get(id));
      kfs.check(k);
      const items = k.items.map((x, i) => {
        const { title } = kfs.describe(x);
        if (x.kind === 'doc') return { kind: 'doc', title, doc: printable(x.doc) };
        const file = store.image(x.asset);
        must(file, `Матеріал ${i + 1} («${title}»): файл не знайдено в теці assets. Приберіть його й додайте знову.`);
        return x.kind === 'pdf' ? { kind: 'pdf', title, bytes: Buffer.from(file.slice(file.indexOf(',') + 1), 'base64') } : { kind: 'image', title, name: x.name, image: file };
      });
      const { bytes, pages } = await casefile.build({ no: k.no, title: k.title, items, toPdf, cover: (x) => kfs.cover(k, x) });
      const file = await kfFile(k);
      try { await host.write(file, Buffer.from(bytes)); } catch (e) {
        if (['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) fail('Попередній PDF цього кейс-файлу відкритий в іншій програмі. Закрийте його й спробуйте ще раз.');
        throw e;
      }
      // Поки складали, картку могли змінити: тоді позначка лишається старішою за зміну
      const live = store.get('kfs', k.id);
      if (live) { live.made = { at: live.updatedAt === k.updatedAt ? now() : k.updatedAt, pages, bytes: bytes.length }; store.save(); }
      return { file, pages, bytes: bytes.length };
    },
    async openKf({ id }) {
      const file = await kfFile(kfs.get(id));
      must(await host.exists(file), 'Сформованого файлу вже немає. Сформуйте PDF ще раз.');
      must(!(await host.openPath(file)), 'Не знайдено програму для PDF.');
    },
    async copyKf({ id }) {
      const file = await kfFile(kfs.get(id));
      must(await host.exists(file), 'Сформованого файлу вже немає. Сформуйте PDF ще раз.');
      must(await host.clipFiles([file]), 'Не вдалося скопіювати файл. Натисніть «Показати файл» і перетягніть його в Discord.');
    },

    // ---------- кошик і автоматичні копії ----------
    trash: () => trash.list(),
    restoreTrash: ({ id }) => trash.restore(id),
    emptyTrash: () => trash.empty(),
    snapshots: () => snapshots.list(),
    /** Повернути дані з автоматичної копії; теперішні перед цим теж копіюються. Заплановане не повертається: його час міг минути. */
    async restoreSnapshot({ id }) { return adopt({ ...(await snapshots.open(String(id))), jobs: [] }); },

    // ---------- документи ----------
    preview: (x) => docs.preview({ type: x.type, input: plain(x.input), options: plain(x.options) }),
    sign: (x) => ({ id: docs.sign({ type: x.type, input: plain(x.input), options: plain(x.options), draftId: x.draftId, force: x.force === true }).id }),
    saveDraft(x) {
      const type = docs.catalogue().find((t) => t.key === x?.type);
      must(type, 'Цей документ ваша посада не видає.');
      const row = { side: settings().side, type: type.key, title: type.title, input: plain(x.input), options: plain(x.options), updatedAt: now() };
      const old = x.id ? store.get('drafts', x.id) : null;
      const d = old ? Object.assign(old, row) : store.insert('drafts', row);
      store.save();
      return { id: d.id };
    },
    view: ({ id }) => docs.view(id),
    annul: ({ id, reason }) => ({ id: docs.annul(id, reason).id }),
    removeDoc({ id }) {
      docs.get(id);
      const put = trash.put('docs', id);
      scheduler.forget('doc', id);
      return { trash: put };
    },
    saveLayout: ({ id, layout, stamps }) => docs.saveLayout(id, layout, stamps),
    saveTemplate: ({ type, layout }) => docs.saveTemplate(type, layout),
    renumber: ({ id, regNo, force }) => docs.renumber(id, regNo, force === true),
    saveNumbering: ({ rows }) => docs.saveNumbering(rows),
    numberingIssues: () => docs.numberingIssues(),
    /** Пошук у журналі: id документів, у яких є текст q (вид type — за бажанням). */
    searchDocs: ({ q, type }) => docs.search(q, type),
    setDone: ({ id, done }) => docs.setDone(id, done),

    // ---------- кадровий реєстр ----------
    registry() {
      const { rows, audit } = staff();
      return { people: rows, audit, outside: sideRows('outside').sort((a, b) => b.date - a.date) };
    },

    // ---------- документи інших посадових осіб ----------
    saveOutside({ id, ...input }) {
      const row = normalizeOutside(plain(input), settings().side);
      const old = id ? store.get('outside', String(id)) : null;
      must(!id || (old && old.side === settings().side), 'Цього запису вже немає.');
      const r = old ? Object.assign(old, row) : store.insert('outside', row);
      store.save();
      return { id: r.id };
    },
    removeOutside({ id }) {
      return { trash: trash.put('outside', String(id)) };
    },
    /** Таблиця CSV з документами інших посадових осіб. Повторні рядки (та сама дата, подія, людина й номер) не додаються. */
    async importOutside() {
      const file = await host.open('Таблиця з кадровими документами', 'Таблиця CSV', 'csv,txt');
      if (!file) return null;
      const { rows, skipped, more } = fromTable(parseCsv(decode(await host.readBytes(file))), settings().side);
      const had = sideRows('outside');
      let dup = 0;
      for (const r of rows) {
        if (had.some((x) => sameAs(x, r))) { dup += 1; continue; }
        had.push(store.insert('outside', r));
      }
      store.save();
      return { added: rows.length - dup, dup, skipped: skipped.slice(0, 20), skippedCount: skipped.length, more };
    },
    /** Порожня таблиця з назвами стовпців і прикладом — у папку з документами. */
    async outsideTemplate() {
      const file = path.join(await exportDir(), 'Феміда NG — зразок таблиці кадрових документів.csv');
      await host.write(file, toCsv(OUTSIDE_HEAD, OUTSIDE_EXAMPLE));
      return { file };
    },

    // ---------- схожі люди в довіднику ----------
    /** Пари записів довідника, схожих на одну людину: однаковий паспорт або схоже ім’я без різних паспортів. */
    peopleTwins: () => pairs(store.list('people')).map(([a, b, why]) => ({ a: a.id, b: b.id, why })),
    /** Лишити keep, а drop прибрати: документи, чернетки й справи посилаються на keep; порожні поля keep доповнюються з drop. */
    mergePeople({ keep, drop }) {
      const [k, d] = [store.get('people', String(keep)), store.get('people', String(drop))];
      must(k && d && k.id !== d.id, 'Цих людей уже немає в довіднику.');
      if (!k.passport && d.passport) k.passport = d.passport;
      if (!k.position && d.position) Object.assign(k, { position: d.position, title: d.title, ministry: d.ministry });
      for (const row of store.list('docs')) if (row.fields) row.fields = swap(row.fields, d.id, k.id);
      for (const row of store.list('drafts')) if (row.input) row.input = swap(row.input, d.id, k.id);
      for (const list of ['cases', 'pcases']) {
        for (const row of store.list(list)) for (const [key, v] of Object.entries(row)) if (key !== 'id') row[key] = swap(v, d.id, k.id);
      }
      // Видалене теж може повернутися з кошика — посилання мають бути вже новими
      for (const t of store.list('trash')) t.row = { ...swap(t.row, d.id, k.id), id: t.row.id };
      store.remove('people', d.id);
      store.save();
      return { id: k.id };
    },

    registryPerson({ key }) {
      const p = staff().persons.get(String(key ?? ''));
      must(p, 'Цієї людини в кадровому реєстрі немає.');
      return p;
    },
    /** Таблиця для Excel у папку з документами: what = journal | registry | cases. */
    async exportCsv({ what }) {
      must(TABLES[what], 'Невідома таблиця.');
      const { name, head, rows } = TABLES[what]();
      const file = path.join(await exportDir(), fileName(`${name} — ${SIDES[settings().side]?.name ?? ''} ${day(now())}`) + '.csv');
      try { await host.write(file, toCsv(head, rows)); } catch (e) {
        if (['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) fail('Файл відкритий в іншій програмі. Закрийте його в Excel і спробуйте ще раз.');
        throw e;
      }
      return { file, count: rows.length };
    },

    // ---------- файли ----------
    async savePng({ id }) {
      const d = printable(id);
      const pages = await png(d);
      const dir = await exportDir();
      const files = pages.map((_, i) => path.join(dir, sheetName(d, i, pages.length)));
      for (const [i, buf] of pages.entries()) await host.write(files[i], buf);
      return { file: files[0], count: files.length };
    },
    async savePdf({ id }) {
      const d = printable(id);
      const file = path.join(await exportDir(), `${baseName(d)}.pdf`);
      await host.write(file, await toPdf(d));
      return { file, count: 1 };
    },
    /** Друк — через переглядач PDF: він є в кожній Windows і має повне вікно друку. */
    async print({ id }) {
      const d = printable(id);
      const file = path.join(TMP, `${baseName(d)} ${now()}.pdf`);
      await host.write(file, await toPdf(d));
      const err = await host.openPath(file);
      must(!err, 'Не знайдено програму для PDF. Збережіть PDF і надрукуйте його з іншої програми.');
    },
    async copyPage({ id, page }) {
      const pages = await png(printable(id));
      const sheet = pages[Math.min(Number(page) || 0, pages.length - 1)];
      await host.clipPng(b64(sheet));
    },
    copyText: ({ text }) => host.clipText(clean(text, LONG)),
    async reveal({ file }) {
      const dir = await exportDir();
      if (file && typeof file === 'string' && path.dirname(file).toLowerCase() === dir.toLowerCase() && await host.exists(file)) await host.reveal(file);
      else await host.openPath(dir);
      return null;
    },

    // ---------- публікація ----------
    /** Людина входить на сторінці Discord і обирає канал. Адреса каналу до вікна не потрапляє. */
    async discordLogin() {
      const { url, author, avatar } = await login.channel();
      linked = { ref: String(now()), url };
      return { ref: linked.ref, author, avatar };
    },
    saveTarget({ ref, ...x }) {
      must(!ref || linked?.ref === ref, 'Увійдіть через Discord ще раз.');
      return targets.save(ref ? { ...x, url: linked.url } : x);
    },
    async checkTarget({ target }) { return { name: clean((await sender.check(targets.webhook(target))).name, 80) }; },
    async send(x) { await deliver(x); scheduler.settle(x.id, x.target); },
    markSent({ id, target }) { targets.mark(docs.get(id), target); scheduler.settle(id, target); },
    schedule({ id, target, text, thread, at }) {
      if (targets.get(target).kind === 'webhook') targets.webhook(target);
      return scheduler.add({ doc: id, target, text, thread, at });
    },
    moveJob: ({ id, at }) => scheduler.move(id, at),
    sendJob: ({ id }) => scheduler.now(id),
    removeJob: ({ id }) => scheduler.remove(id),
    saveAutostart({ on }) { settings().autostart = on === true; store.save(); changed(); },
    /** Сторінка відкривається там, де людина вже ввійшла: у програмі Discord або у браузері. */
    async openTarget({ target, text }) {
      const { url, kind } = targets.get(target);
      must(kind !== 'webhook' && /^https:\/\//.test(url), 'У цього місця немає сторінки.');
      if (text) await host.clipText(clean(text, LONG));
      const direct = discordApp(url);
      await host.openUrl(direct && await host.hasProtocol('discord') ? direct : url);
    },
    async prepareDrag({ id }) {
      const d = printable(id);
      const pages = await png(d);
      const dir = path.join(TMP, String(now()));
      const files = pages.map((_, i) => path.join(dir, sheetName(d, i, pages.length)));
      for (const [i, buf] of pages.entries()) await host.write(files[i], buf);
      drag.clear();
      drag.set(id, { files });
      await host.prepareDrag(id, files, b64(pages[0]));
      return { count: files.length };
    },
    /** Усі аркуші в буфері обміну як файли: одне Ctrl+V прикріплює їх до повідомлення. */
    async copySheets({ id }) {
      await this.prepareDrag({ id });
      must(await host.clipFiles(drag.get(id).files), 'Не вдалося скопіювати аркуші. Перетягніть їх мишею.');
      return { count: drag.get(id).files.length };
    },

    // ---------- бібліотека зразків ----------
    /** Обране й перша сторінка зразків за фільтрами; mine — ті, що видає ця посада. Без зв’язку — лише обране й пояснення. */
    async library(filters) {
      const favs = store.list('favs').map(({ ref, type, label, title, note, author, at, taken }) => onShelf({ id: ref, type, label, title, note, author, at, taken, fav: true })).filter(Boolean);
      const base = { favs, items: [], next: '', options: { forms: [], types: [] }, filters: {}, error: '', signedIn: library.signedIn() };
      try {
        return { ...base, ...(await libraryPage(filters)) };
      } catch (e) {
        return { ...base, error: e.message };
      }
    },
    /** Наступна сторінка (after) або та сама перша за новими фільтрами. */
    libraryPage: (filters) => libraryPage(filters),
    /** «Корисно»: { on, useful } */
    voteSample: ({ id, on }) => library.vote(String(id), on === true),
    async sample({ id }) {
      const { payload, ...row } = await getSample(String(id));
      const options = optionsOf(payload);
      // Зразок іншої посади показуємо так, як він виглядає в неї
      const { doc } = (row.mine ? docs : docsAs(row.post)).preview({ type: row.type, input: payload.input, options });
      return { ...row, fav: Boolean(favOf(row.id)), input: payload.input, options, doc };
    },
    async toggleFav({ id }) {
      const old = favOf(id);
      if (old) store.remove('favs', old.id);
      else {
        const { id: ref, type, label, title, note, author, at, taken, payload } = await getSample(String(id));
        store.insert('favs', { ref, type, label, title, note, author, at, taken, payload });
        library.take(ref).catch(() => {});
      }
      store.save();
      return !old;
    },
    // Обране вже пораховано
    sampleTaken({ id }) { if (!favOf(id)) library.take(String(id)).catch(() => {}); },
    /** Підписаний документ → зразок без імен. Далі людина переглядає й править його сама. */
    shareStart({ id }) {
      const d = docs.get(id);
      const { key, title, fields } = docs.catalogue().find((t) => t.key === docs.def(d.type).key);
      const override = docs.isManual(d) ? { head1: d.heading[0], head2: d.heading[1], title: d.title, body: d.body.join('\n\n') } : null;
      return { type: key, title, fields: sampleFields(fields), ...sample(key, { input: d.fields, layout: d.layout, override }, hide([...everyone(), ...citizens(d.fields)])) };
    },
    samplePreview({ type, payload }) {
      const p = sample(type, payload);
      must(p, 'Зразок пошкоджено.');
      const { doc } = docs.preview({ type, input: p.input, options: optionsOf(p) });
      // Бланк складено від вашого імені, а інші побачать своє
      const text = hide([docs.me()]);
      return { ...doc, title: text(doc.title), heading: doc.heading.map(text), body: doc.body.map(text), signerName: GAP, signatureImage: null, sealImage: null };
    },
    async share({ type, title, note, anonymous, payload }) {
      const def = docs.def(type);
      const ready = sample(type, payload);
      must(ready, 'Зразок пошкоджено.');
      const { label } = docs.preview({ type, input: ready.input });
      return library.share({ type: def.key, label, title: clean(title, 80), note: clean(note, 300), anonymous: anonymous === true, payload: ready });
    },
    /** Бібліотека дізнається від Discord лише те, хто це: ні серверів, ні повідомлень. */
    libraryLogin: () => login.person((token) => library.login(token)),
    libraryLogout: () => library.logout(),
    async mySamples() {
      const r = await library.mine();
      return { ...r, items: r.items.map((x) => ({ ...x, typeName: BY_KEY[x.type]?.title ?? '' })) };
    },
    reportSample: ({ id, reason }) => library.report(id, reason),
    removeSample: ({ id }) => library.remove(id),
    /** Для рішення власника: увесь текст, навіть коли цей вид видає інша посада. */
    async sampleText({ id }) {
      const { type, payload } = await library.item(String(id));
      const p = sample(type, payload);
      const lines = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(lines) : []);
      return p ? lines([p.input, p.override, p.layout?.extra.map((x) => x.text)]).filter(Boolean).join('\n\n') : 'Невідомий вид документа.';
    },
    libraryDesk: () => library.desk(),
    libraryDecide: ({ id, action, who }) => library.decide({ id, action, who }),

    // ---------- резервна копія і перенос ----------
    /** Копія — один файл із вбудованими зображеннями (як у версіях до 1.2.0); відновлення розкладає їх у файли.
     * З паролем — файл переносу: зашифрований і разом з адресами каналів Discord (без пароля їх у файлі немає). */
    async backup({ sealed = false, password = '' } = {}) {
      // Файл переносу без пароля не стає тихо звичайною копією
      if (sealed) must(String(password).length >= TRANSFER_MIN, `Пароль — щонайменше ${TRANSFER_MIN} знаків.`);
      const day = new Date().toISOString().slice(0, 10);
      const file = sealed
        ? await host.save('Файл переносу', path.join(await exportDir(), `Феміда NG — перенос ${day}.femida`), 'Файл переносу «Феміди NG»', 'femida')
        : await host.save('Резервна копія', path.join(await exportDir(), `Феміда NG — копія ${day}.json`), 'Копія «Феміди NG»', 'json');
      if (!file) return null;
      const hooks = (t) => (sealed && t.kind === 'webhook' && t.secret ? { hook: box.open(t.secret) || null } : {});
      const data = { ...store.full(), library: '', rules: undefined, jobs: [], trash: [], targets: store.list('targets').map((t) => ({ ...t, secret: null, ...hooks(t) })) };
      await host.write(file, sealed ? await seal(data, password) : JSON.stringify(data));
      return { file, sealed };
    },
    /** Звичайна копія відновлюється одразу; файл переносу спершу просить пароль (restoreUnlock). */
    async restore() {
      pending = null;
      const file = await host.open('Відновити з копії або файлу переносу', 'Копія або файл переносу «Феміди NG»', 'json,femida');
      if (!file) return false;
      let raw = null;
      try { raw = JSON.parse(await host.read(file)); } catch { /* пояснення дасть перевірка */ }
      if (isSealed(raw)) {
        pending = raw;
        return { locked: true };
      }
      pending = null;
      return adopt(raw);
    },
    restoreCancel() { pending = null; },
    async restoreUnlock({ password }) {
      must(pending, 'Спершу оберіть файл переносу.');
      const raw = await unseal(pending, password);
      pending = null;
      // Адреси каналів шифруються ключем цього комп’ютера
      if (raw && Array.isArray(raw.targets)) {
        raw.targets = raw.targets.filter((t) => t && typeof t === 'object').map(({ hook, ...t }) => ({ ...t, secret: typeof hook === 'string' && hook ? box.lock(hook) : null }));
      }
      return adopt(raw);
    },

    // ---------- звіт про проблему ----------
    /** Що піде разом із текстом людини: версія, система й остання помилка без імен, посилань і шляхів. Тексти документів не надсилаються. */
    problemInfo,
    /** Розробникові в Telegram через сервер бібліотеки; сервер недоступний — форма на GitHub з тим самим. */
    // error — та помилка, яку показало вікно, коли відкрилося (а не та, що сталася після): надсилається рівно показане, ще раз очищене
    reportProblem: ({ text, contact, error }) => sendProblem({ library, open: (url) => host.openUrl(url), info: { ...problemInfo(), error: scrubError(error) }, text, contact }),
  };
  return { actions, scheduler, rules, snapshots };
}

module.exports = { createApi };
