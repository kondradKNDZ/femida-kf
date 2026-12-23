// Пакет правил: перевірка, підпис, застосування поверх вбудованого й повернення до нього.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { NOW, people, cases } = require('./samples');
const { Store } = require('../src/engine/store');
const { Court } = require('../src/engine/court');
const { Docs } = require('../src/engine/docs');
const { SIDES, POS, posTitle } = require('../src/engine/positions');
const { BY_KEY } = require('../src/engine/doctypes');
const rules = require('../src/engine/rules');
const { createRules } = require('../src/rules');

Date.now = () => NOW;
const H = 3600e3;

function setup(position, store = new Store()) {
  const [key, ministry = null] = position.split(':');
  const side = Object.keys(SIDES).find((k) => SIDES[k].positions.includes(key));
  store.data.settings.side = side;
  Object.assign(store.data.settings.profiles[side], { name: 'Тест Підписант', passport: '1', position: key, ministry });
  store.data.people = structuredClone(people);
  store.data.cases = structuredClone(cases);
  return { store, docs: new Docs(store, new Court(store)) };
}

const keys = () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  return { privateKey, pub: Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64') };
};
const signed = (pack, privateKey) => {
  const text = typeof pack === 'string' ? pack : JSON.stringify(pack);
  return { pack: text, sig: rules.signPack(text, privateKey) };
};

const PACK = {
  v: 1,
  id: '2026-12-10',
  notes: 'Перевірка',
  positions: {
    udo_head: { title: 'Начальник УДО', titleGen: 'Начальника УДО' },
    udo_off: { appointLaw: 'ст. 99 Нового закону' },
  },
  types: {
    prp: { title: 'Припис прокурора', law: 'ст. 42-1 Закону', fields: { org: { label: 'Орган', hint: 'Кому припис', options: ['НПУ', 'Митна служба'] } } },
    doruch: { disabled: true },
  },
  laws: { pros: 'Закону штату NG «Про прокуратуру»' },
  phrases: { inForce: 'Наказ діє з моменту оприлюднення.' },
};
const prp = { org: 'Митна служба', text: 'Усунути порушення.' };

test.afterEach(() => rules.reset());

test('перевірка пакета: правильний, невідоме пропускається, помилка відкидає весь пакет', () => {
  const { pack, warnings } = rules.check({ ...PACK, future: 1, positions: { ...PACK.positions, nobody: { title: 'X' } }, types: { ...PACK.types, post_inspect: { fields: { kind: { options: ['a'] }, zzz: { label: 'x' } } } } });
  assert.equal(pack.id, '2026-12-10');
  assert.deepEqual(pack.positions.udo_head, { title: 'Начальник УДО', gen: 'Начальника УДО' });
  assert.deepEqual(pack.types.doruch, { disabled: true });
  assert.equal(pack.types.post_inspect, undefined, 'від виду перевірки залежить код: список не змінюється');
  for (const w of ['future', 'positions.nobody', 'types.post_inspect.fields.kind.options', 'types.post_inspect.fields.zzz']) assert.ok(warnings.some((x) => x.startsWith(w)), w);

  const bad = [
    null, [], 'текст', { ...PACK, v: 2 }, { ...PACK, id: '09.12.2026' }, { ...PACK, id: '2026-02-30' }, { ...PACK, id: undefined },
    { ...PACK, positions: [] }, { ...PACK, positions: { pm: 'Прем’єр' } }, { ...PACK, positions: { pm: { title: 5 } } }, { ...PACK, positions: { pm: { title: '  ' } } },
    { ...PACK, positions: { pm: { title: 'а'.repeat(201) } } }, { ...PACK, positions: { pm: { title: 'Прем\u0000єр' } } }, { ...PACK, positions: { pm: { title: 'два\nрядки' } } },
    { ...PACK, types: { prp: { disabled: 'так' } } }, { ...PACK, types: { prp: { law: '' } } }, { ...PACK, types: { prp: { fields: { org: { options: [] } } } } },
    { ...PACK, types: { prp: { fields: { org: { options: ['НПУ', 'НПУ'] } } } } }, { ...PACK, types: { prp: { fields: { org: { options: 'НПУ' } } } } },
    { ...PACK, laws: { pros: 7 } }, { ...PACK, phrases: { inForce: ['x'] } }, { ...PACK, notes: 5 },
  ];
  for (const p of bad) assert.throws(() => rules.check(p), rules.PackError, JSON.stringify(p)?.slice(0, 120));
  assert.ok(rules.compareIds('2026-12-09.2', '2026-12-09') > 0);
  assert.ok(rules.compareIds('2026-12-09.10', '2026-12-09.9') > 0);
  assert.ok(rules.compareIds('2026-12-10', '2026-12-09.99') > 0);
  assert.equal(rules.compareIds('2026-12-09', '2026-12-09.0'), 0);
});

test('підпис: свій ключ — так; чужий ключ, змінений текст, змінений підпис — ні', () => {
  const { privateKey, pub } = keys();
  const s = signed(PACK, privateKey);
  assert.equal(rules.open(s, pub).pack.id, PACK.id);
  assert.equal(rules.open(s, keys().pub), null, 'чужий ключ');
  assert.equal(rules.open({ ...s, pack: s.pack.replace('Начальник', 'Наставник') }, pub), null, 'змінений текст');
  const sig = Buffer.from(s.sig, 'base64');
  sig[5] ^= 1;
  assert.equal(rules.open({ ...s, sig: sig.toString('base64') }, pub), null, 'змінений підпис');
  assert.equal(rules.open(s, ''), null, 'ключа немає — пакети вимкнено');
  assert.equal(rules.open(s), null, 'вбудований ключ ще порожній');
  assert.equal(rules.RULES_KEY, '');
  for (const x of [null, {}, { pack: s.pack }, { pack: 1, sig: s.sig }, { pack: s.pack, sig: 'abc' }]) assert.equal(rules.open(x, pub), null);
  // Підписаний, але неправильний пакет теж не діє
  assert.equal(rules.open(signed({ ...PACK, v: 2 }, privateKey), pub), null);
  assert.equal(rules.open(signed('{зле', privateKey), pub), null);
});

test('застосування: назви, закони, поля, фрази й вимкнений вид; повернення — дослівно як було', () => {
  const before = {
    prp: setup('pros').docs.preview({ type: 'prp', input: { ...prp, org: 'НПУ' } }).doc,
    nak: setup('gp').docs.preview({ type: 'nak', input: { title: 'Про порядок', points: 'Перше' } }).doc,
    udo: setup('udo_head').docs.preview({ type: 'hr_appoint', input: { person: { name: 'Петро Умовний', passport: '777' }, from: 'udo_agent', to: 'udo_off' } }).doc,
  };
  assert.ok(rules.apply(rules.check(PACK).pack));
  assert.equal(rules.current().id, PACK.id);

  // Каталог: назва, закон, поле; вимкнений вид зник
  const pros = setup('pros').docs;
  const cat = pros.catalogue().find((t) => t.key === 'prp');
  assert.equal(cat.title, 'Припис прокурора');
  assert.equal(cat.law, 'ст. 42-1 Закону');
  const org = cat.fields.find((f) => f.k === 'org');
  assert.deepEqual([org.label, org.hint, org.options.map((o) => o.v)], ['Орган', 'Кому припис', ['НПУ', 'Митна служба']]);
  assert.ok(setup('pm').docs.catalogue().length);
  assert.ok(!setup('pm').docs.catalogue().some((t) => t.key === 'doruch'), 'вимкнений вид');
  assert.throws(() => setup('pm').docs.def('doruch'), /вимкнено пакетом правил/);
  // Новий варіант списку приймається й потрапляє в текст
  const p = pros.preview({ type: 'prp', input: prp });
  assert.equal(p.missing, null);
  assert.equal(p.doc.title, 'Прокурорський припис: Митна служба');

  // Стандартна фраза
  const nak = setup('gp').docs.preview({ type: 'nak', input: { title: 'Про порядок', points: 'Перше' } }).doc;
  assert.ok(nak.body.some((x) => x.includes('Наказ діє з моменту оприлюднення.')));
  assert.ok(!nak.body.some((x) => x.includes('Цей наказ набирає чинності')));

  // Посада: підпис, родовий відмінок, список посад у формі, стаття призначення
  assert.equal(posTitle('udo_head'), 'Начальник УДО');
  const { docs } = setup('udo_head');
  const udo = docs.preview({ type: 'hr_appoint', input: { person: { name: 'Петро Умовний', passport: '777' }, from: 'udo_agent', to: 'udo_off' } }).doc;
  assert.equal(udo.signerTitle, 'Начальник УДО');
  assert.ok(udo.body.join('\n').includes('ст. 99 Нового закону'), udo.body.join('\n'));
  const appoint = setup('pm').docs.catalogue().find((t) => t.key === 'ukz_appoint').fields.find((f) => f.k === 'position');
  assert.equal(appoint.options.find((o) => o.v === 'udo_head').l, 'Начальник УДО');
  const ukz = setup('pm').docs.preview({ type: 'ukz_appoint', input: { action: 'appoint', person: 'p3', position: 'udo_head' } }).doc;
  assert.ok(ukz.body.join('\n').includes('на посаду Начальника УДО'), ukz.body.join('\n'));

  // Назва закону в тексті
  const insp = setup('gp').docs.preview({ type: 'post_inspect', input: { org: 'НПУ', kind: 'Планова', at: NOW + 30 * H, head: 'p7', subject: ['Службова документація'] } }).doc;
  assert.ok(insp.body.join('\n').includes('Закону штату NG «Про прокуратуру»'));

  // Повернення: усе як до пакета
  rules.apply(null);
  assert.equal(rules.current(), null);
  assert.equal(POS.udo_head.title, 'Керівник УДО');
  assert.equal(BY_KEY.doruch.hidden, undefined);
  assert.deepEqual(setup('pros').docs.preview({ type: 'prp', input: { ...prp, org: 'НПУ' } }).doc, before.prp);
  assert.deepEqual(setup('gp').docs.preview({ type: 'nak', input: { title: 'Про порядок', points: 'Перше' } }).doc, before.nak);
  assert.deepEqual(setup('udo_head').docs.preview({ type: 'hr_appoint', input: { person: { name: 'Петро Умовний', passport: '777' }, from: 'udo_agent', to: 'udo_off' } }).doc, before.udo);
  assert.match(setup('pros').docs.preview({ type: 'prp', input: prp }).missing, /зі списку/);
  assert.ok(setup('pm').docs.catalogue().some((t) => t.key === 'doruch'));
});

test('пакет, що зламався під час застосування, не ламає документів', () => {
  const ok = setup('pros').docs.preview({ type: 'prp', input: { ...prp, org: 'НПУ' } }).doc;
  // Минаючи перевірку: options — не список
  assert.equal(rules.apply({ id: '2026-12-09', positions: { pm: { title: 'Інший' } }, types: { prp: { title: 'Х', fields: { org: { options: 5 } } } } }), false);
  assert.equal(rules.current(), null);
  assert.equal(POS.pm.title, "Прем'єр-міністр штату NG");
  assert.equal(BY_KEY.prp.title, 'Прокурорський припис');
  assert.deepEqual(setup('pros').docs.preview({ type: 'prp', input: { ...prp, org: 'НПУ' } }).doc, ok);
});

/** Сервер: віддає те, що в body, або кидає помилку мережі. */
const server = () => {
  const s = { body: null, status: 204, calls: 0, down: false };
  s.request = async (url) => {
    s.calls += 1;
    assert.equal(url, 'http://library.test/rules');
    if (s.down) throw new Error('offline');
    return { status: s.body ? 200 : s.status, json: async () => s.body };
  };
  return s;
};

test('застосунок: бере новіший підписаний пакет, тримає його без інтернету, «Повернути вбудовані»', async () => {
  const { privateKey, pub } = keys();
  const store = new Store();
  const s = server();
  const r = createRules({ store, url: 'http://library.test', request: s.request, key: pub });
  assert.deepEqual(r.load(), { on: true, id: '', at: 0, notes: '' });
  assert.equal(await r.check(), false, '204 — пакета немає');
  s.down = true;
  assert.equal(await r.check(), false, 'мережі немає');
  s.down = false;

  s.body = signed(PACK, privateKey);
  assert.equal(await r.check(), true);
  assert.deepEqual(r.info(), { on: true, id: PACK.id, at: NOW, notes: 'Перевірка' });
  assert.equal(POS.udo_head.title, 'Начальник УДО');
  assert.equal(store.data.rules.pack, s.body.pack);
  assert.equal(await r.check(), false, 'той самий пакет');

  // Чужий, змінений і старіший — не беруться
  s.body = signed({ ...PACK, id: '2026-12-11', positions: { udo_head: { title: 'Чужий' } } }, keys().privateKey);
  assert.equal(await r.check(), false);
  s.body = { ...signed({ ...PACK, id: '2026-12-11' }, privateKey), pack: JSON.stringify({ ...PACK, id: '2026-12-11', positions: { udo_head: { title: 'Чужий' } } }) };
  assert.equal(await r.check(), false);
  s.body = signed({ ...PACK, id: '2026-12-01' }, privateKey);
  assert.equal(await r.check(), false);
  s.body = { error: 'зле' };
  assert.equal(await r.check(), false);
  assert.equal(POS.udo_head.title, 'Начальник УДО');

  // Після перезапуску без інтернету — той самий пакет зі збереженого
  rules.reset();
  const again = createRules({ store: new Store(), url: 'http://library.test', request: s.request, key: pub });
  again.load();
  assert.equal(rules.current(), null, 'інші дані — інший стан');
  const restarted = createRules({ store, url: 'http://library.test', request: async () => { throw new Error('offline'); }, key: pub });
  assert.equal(restarted.load().id, PACK.id);
  assert.equal(POS.udo_head.title, 'Начальник УДО');

  // «Повернути вбудовані»: той самий пакет більше не діє, новіший — діє
  assert.equal(restarted.builtin().id, '');
  assert.equal(POS.udo_head.title, 'Керівник УДО');
  assert.equal(restarted.load().id, '');
  s.body = signed(PACK, privateKey);
  assert.equal(await r.check(), false);
  s.body = signed({ ...PACK, id: '2026-12-10.2', positions: { udo_head: { title: 'Очільник УДО' } } }, privateKey);
  assert.equal(await r.check(), true);
  assert.equal(r.info().id, '2026-12-10.2');
  assert.equal(POS.udo_head.title, 'Очільник УДО');

  // Пакет у файлі даних переживає збереження й читання; сміття відкидається
  const copy = new Store();
  copy.replace(JSON.parse(JSON.stringify(store.data)));
  assert.equal(copy.data.rules.pack, store.data.rules.pack);
  copy.replace({ ...JSON.parse(JSON.stringify(store.data)), rules: { pack: 5, sig: null, at: 'x', off: [] } });
  assert.deepEqual(copy.data.rules, { pack: '', sig: '', at: 0, off: '' });
});

test('без вбудованого ключа застосунок на сервер по правила не ходить', async () => {
  const s = server();
  const r = createRules({ store: new Store(), url: 'http://library.test', request: s.request });
  assert.deepEqual(r.load(), { on: false, id: '', at: 0, notes: '' });
  assert.equal(await r.check(), false);
  assert.equal(s.calls, 0);
});

test('пакет, не новіший за випуск (BASE_ID), не діє — навіть збережений до оновлення', async () => {
  const { privateKey, pub } = keys();
  assert.match(rules.BASE_ID, /^\d{4}-\d{2}-\d{2}$/);
  for (const id of [rules.BASE_ID, `${rules.BASE_ID}.0`, '2026-01-01']) assert.equal(rules.open(signed({ ...PACK, id }, privateKey), pub), null, id);
  assert.equal(rules.open(signed({ ...PACK, id: `${rules.BASE_ID}.1` }, privateKey), pub).pack.id, `${rules.BASE_ID}.1`);

  // Збережений до оновлення старий пакет: після запуску не діє, новіший із сервера береться
  const store = new Store();
  const old = signed({ ...PACK, id: rules.BASE_ID }, privateKey);
  Object.assign(store.data.rules, { pack: old.pack, sig: old.sig, at: NOW });
  const s = server();
  const r = createRules({ store, url: 'http://library.test', request: s.request, key: pub });
  assert.equal(r.load().id, '');
  assert.equal(POS.udo_head.title, 'Керівник УДО');
  s.body = old;
  assert.equal(await r.check(), false, 'з сервера старий теж не береться');
  s.body = signed({ ...PACK, id: `${rules.BASE_ID}.1` }, privateKey);
  assert.equal(await r.check(), true);
  assert.equal(r.info().id, `${rules.BASE_ID}.1`);
});

test('ключі на кшталт constructor у пакеті — невідомі, а не вбудовані властивості', () => {
  const odd = ['constructor', 'hasOwnProperty', 'toString', '__proto__'];
  const raw = JSON.parse(JSON.stringify({ ...PACK, types: {}, positions: {} }));
  for (const k of odd) {
    Object.defineProperty(raw.types, k, { value: { title: 'Х', disabled: true }, enumerable: true });
    Object.defineProperty(raw.positions, k, { value: { title: 'Х' }, enumerable: true });
  }
  const { pack, warnings } = rules.check(raw);
  assert.deepEqual([Object.keys(pack.types), Object.keys(pack.positions)], [[], []]);
  for (const k of odd) assert.ok(warnings.some((w) => w.startsWith(`types.${k}`)), k);
  // Навіть мимо перевірки apply їх не чіпає, а def() не бере вбудованих властивостей за вид
  assert.ok(rules.apply({ id: '2026-12-10', positions: {}, types: { constructor: { title: 'Х', disabled: true } }, phrases: {} }));
  assert.equal(typeof BY_KEY.constructor, 'function');
  assert.equal(BY_KEY.constructor.hidden, undefined);
  assert.throws(() => setup('pm').docs.def('constructor'), /ваша посада не видає/);
  assert.throws(() => setup('pm').docs.def('hasOwnProperty'), /ваша посада не видає/);
});

test('фраза з «$&» і «$1» у пакеті потрапляє в текст дослівно', () => {
  const to = 'Наказ діє з $& і $1 та $$ моменту.';
  assert.ok(rules.apply(rules.check({ ...PACK, phrases: { inForce: to } }).pack));
  const nak = setup('gp').docs.preview({ type: 'nak', input: { title: 'Про порядок', points: 'Перше' } }).doc;
  assert.ok(nak.body.some((x) => x.includes(to)), nak.body.join('\n'));
});

test('приклад пакета з docs перевіряється без попереджень', () => {
  const { warnings, pack } = rules.check(require('../docs/rules-example.json'));
  assert.deepEqual(warnings, []);
  assert.ok(rules.apply(pack));
});
