// Пакет правил із сервера бібліотеки: GET /rules → { pack, sig }. Підпис перевіряє цей комп’ютер вбудованим ключем,
// тож ні сервер, ні мережа не можуть підсунути свій текст. Прийнятий пакет зберігається в даних і працює без інтернету.
const engine = require('./engine/rules');

/** store — дані застосунку; key — відкритий ключ (типово вбудований); request — fetch. */
function createRules({ store, url, request, key = engine.RULES_KEY, now = () => Date.now() }) {
  const saved = () => store.data.rules;
  // Перевірений збережений пакет: { pack, warnings } або null
  let stored = null;

  /** Застосувати збережене: пакет, від якого відмовилися, не діє. */
  function load() {
    const r = saved();
    stored = key && r.pack ? engine.open({ pack: r.pack, sig: r.sig }, key) : null;
    engine.apply(stored && stored.pack.id !== r.off ? stored.pack : null);
    return info();
  }

  /** Новий пакет із сервера. → true, якщо прийнято новіший. Помилки мережі й чужі пакети мовчки пропускаються. */
  async function check() {
    if (!key || !url) return false;
    let body;
    try {
      const r = await request(`${url}/rules`, { method: 'GET', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(20000) });
      if (r.status !== 200) return false;
      body = await r.json();
    } catch {
      return false;
    }
    const got = engine.open(body, key);
    if (!got || (stored && engine.compareIds(got.pack.id, stored.pack.id) <= 0)) return false;
    Object.assign(saved(), { pack: body.pack, sig: body.sig, at: now() });
    store.save();
    load();
    return true;
  }

  /** «Повернути вбудовані»: цей пакет більше не діє, наступний новіший — діятиме. */
  function builtin() {
    if (stored) saved().off = stored.pack.id;
    store.save();
    return load();
  }

  function info() {
    const pack = engine.current();
    return { on: Boolean(key), id: pack?.id ?? '', at: pack ? saved().at : 0, notes: pack?.notes ?? '' };
  }

  return { load, check, builtin, info };
}

module.exports = { createRules };
