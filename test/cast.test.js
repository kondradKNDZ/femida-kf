const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const path = require('path');
const { Store, CAST_MAX } = require('../src/engine/store');
const { createApi } = require('../src/api');
const { nodeHost, box } = require('./node-host');

function setup() {
  const store = new Store();
  store.data.settings.side = 'gov';
  Object.assign(store.data.settings.profiles.gov, { name: 'Ольга Перша', passport: '109', position: 'kau', ministry: null, signature: 'sig1', seal: null });
  const info = { documents: os.tmpdir(), userData: os.tmpdir(), temp: path.join(os.tmpdir(), 'femida-cast'), version: '2.1.0', os: 'Windows' };
  const { actions } = createApi({ store, host: nodeHost().host, info, box, notify: () => {}, changed: () => {}, request: async () => { throw new Error('offline'); } });
  return { store, actions, s: () => store.data.settings };
}

test('персонажі: новий стає поточним, попередній чекає у списку з підписом', () => {
  const { actions, s } = setup();
  const pos = s().profiles.gov.position;
  actions.addCharacter({ side: 'gov', name: 'Іван Другий', passport: '2', position: pos });
  assert.equal(s().profiles.gov.name, 'Іван Другий');
  assert.equal(s().profiles.gov.signature, null);
  assert.equal(s().cast.gov.length, 1);
  const [olga] = s().cast.gov;
  assert.equal(olga.name, 'Ольга Перша');
  assert.equal(olga.signature, 'sig1');

  // Перемикання міняє місцями, нікого не губить
  actions.switchCharacter({ side: 'gov', id: olga.id });
  assert.equal(s().profiles.gov.name, 'Ольга Перша');
  assert.equal(s().profiles.gov.signature, 'sig1');
  assert.deepEqual(s().cast.gov.map((p) => p.name), ['Іван Другий']);
  assert.equal(s().profiles.gov.id, undefined);

  actions.removeCharacter({ side: 'gov', id: s().cast.gov[0].id });
  assert.equal(s().cast.gov.length, 0);
  assert.throws(() => actions.switchCharacter({ side: 'gov', id: 'nope' }), /немає/);
});

test('персонажі: порожнє ім’я й чужа посада не проходять, кількість обмежена', () => {
  const { actions, s } = setup();
  const pos = s().profiles.gov.position;
  assert.throws(() => actions.addCharacter({ side: 'gov', name: '  ', position: pos }), /ім’я/);
  assert.throws(() => actions.addCharacter({ side: 'gov', name: 'Хтось', position: 'judge_nope' }), /посаду/);
  for (let i = 0; i < CAST_MAX; i += 1) actions.addCharacter({ side: 'gov', name: `Персонаж ${i}`, position: pos });
  assert.equal(s().cast.gov.length, CAST_MAX);
  assert.throws(() => actions.addCharacter({ side: 'gov', name: 'Зайвий', position: pos }), /до/);
});

test('персонажі: пошкоджений список у файлі відкидається, справжні лишаються', () => {
  const { store } = setup();
  const raw = JSON.parse(JSON.stringify(store.data));
  const pos = raw.settings.profiles.gov.position;
  raw.settings.cast = { gov: [{ id: 'abc123', name: 'Справжній', position: pos }, { id: '../x', name: 'Злий', position: pos }, { id: 'def', name: '', position: pos }, 'сміття'], court: 'не масив' };
  const { revive } = require('../src/engine/store');
  const out = revive(raw);
  assert.deepEqual(out.settings.cast.gov.map((p) => p.name), ['Справжній']);
  assert.deepEqual(out.settings.cast.court, []);
});

test('персонажі: імена всіх персонажів приховуються у звіті про помилку', () => {
  const store = new Store();
  store.data.settings.side = 'gov';
  Object.assign(store.data.settings.profiles.gov, { name: 'Ольга Перша', passport: '109', position: 'kau' });
  const info = { documents: os.tmpdir(), userData: os.tmpdir(), temp: path.join(os.tmpdir(), 'femida-cast'), version: '2.1.0', os: 'Windows' };
  const { actions } = createApi({ store, host: nodeHost().host, info, box, notify: () => {}, changed: () => {}, lastError: () => 'Помилка: Ольга Перша та Іван Другий', request: async () => { throw new Error('offline'); } });
  actions.addCharacter({ side: 'gov', name: 'Іван Другий', passport: '2', position: 'kau' });
  const { error } = actions.problemInfo();
  assert.doesNotMatch(error, /Ольга|Іван/);
});

test('персонажі: зайве поле id у профілі з файлу відкидається', () => {
  const { revive } = require('../src/engine/store');
  const store = new Store();
  const raw = JSON.parse(JSON.stringify(store.data));
  raw.settings.profiles.gov = { ...raw.settings.profiles.gov, id: 'чуже', name: 'Хтось', extra: 1 };
  const out = revive(raw);
  assert.equal(out.settings.profiles.gov.id, undefined);
  assert.equal(out.settings.profiles.gov.extra, undefined);
  assert.equal(out.settings.profiles.gov.name, 'Хтось');
});
