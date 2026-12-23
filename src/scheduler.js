// Заплановані публікації. Вебхук — надсилається сам; канал у своєму акаунті чи форум — нагадування в потрібний час.
const { must, clean, kyivParse, now, when } = require('./engine/util');

const TICK = 5000;
// Комп’ютер був вимкнений довше — документ не йде сам із запізненням, рішення за людиною
const LATE = 15 * 60 * 1000;
const ACTIVE = ['wait', 'sending'];

class Scheduler {
  /** send(job) — надіслати у вебхук; notify(title, text, docId) — сповіщення Windows; changed() — стан змінився. */
  constructor(store, { send, notify, changed }) {
    Object.assign(this, { store, send, notify, changed, running: false, timer: null });
    for (const j of this.jobs()) if (j.state === 'sending') Object.assign(j, { state: 'failed', error: 'Застосунок закрився під час надсилання. Перевірте канал, перш ніж надсилати ще раз.' });
  }

  jobs() { return this.store.list('jobs'); }
  pending() { return this.jobs().filter((j) => ACTIVE.includes(j.state)); }

  time(raw) {
    const at = kyivParse(raw);
    must(at, 'Вкажіть дату й час.');
    must(at > now() - 60000, 'Цей час уже минув.');
    must(at < now() + 366 * 864e5, 'Планувати можна не далі ніж на рік.');
    return at;
  }

  add({ doc, target, text, thread, at }) {
    const d = this.store.get('docs', doc);
    const t = this.store.get('targets', target);
    must(d && t, 'Документ або місце публікації не знайдено.');
    const time = this.time(at);
    must(t.kind !== 'webhook' || clean(text, 10000).length <= 2000, 'Текст задовгий для Discord: до 2000 знаків.');
    // Один документ в одне місце — один запис: новий час замінює попередній
    this.settle(doc, target);
    const job = this.store.insert('jobs', { side: d.side, doc, target, text: clean(text, 10000), thread: clean(thread, 100), at: time, state: 'wait', error: '' });
    this.save();
    return { id: job.id, at: time };
  }

  move(id, at) {
    const job = this.store.get('jobs', id);
    must(job && job.state !== 'sending', 'Цю публікацію вже не змінити.');
    Object.assign(job, { at: this.time(at), state: 'wait', error: '' });
    this.save();
  }

  remove(id) {
    must(this.store.get('jobs', id)?.state !== 'sending', 'Документ саме надсилається.');
    this.store.remove('jobs', id);
    this.save();
  }

  /** Негайно: те саме надсилання, тільки без очікування. */
  now(id) {
    const job = this.store.get('jobs', id);
    must(job && job.state !== 'sending', 'Документ саме надсилається.');
    Object.assign(job, { at: now(), state: 'wait', error: '' });
    this.save();
    this.tick();
  }

  /** Документ уже опубліковано в цьому місці — чекати чи нагадувати більше не треба. */
  settle(doc, target) {
    const old = this.jobs().filter((j) => j.doc === doc && j.target === target && j.state !== 'sending');
    for (const j of old) this.store.remove('jobs', j.id);
    if (old.length) this.save();
  }

  /** Разом із документом або місцем зникають і їхні заплановані публікації. */
  forget(key, id) { for (const j of this.jobs().filter((x) => x[key] === id)) this.store.remove('jobs', j.id); this.save(); }

  list() {
    return this.jobs().filter((j) => j.side === this.store.data.settings.side).sort((a, b) => a.at - b.at)
      .map((j) => ({ id: j.id, doc: j.doc, to: j.target, at: j.at, state: j.state, error: j.error, regNo: this.store.get('docs', j.doc)?.regNo ?? '', target: this.store.get('targets', j.target)?.name ?? '', auto: this.store.get('targets', j.target)?.kind === 'webhook' }));
  }

  save() { this.store.save(); this.changed(); }
  start() { this.timer ??= setInterval(() => this.tick(), TICK); }
  stop() { clearInterval(this.timer); this.timer = null; }

  async tick() {
    if (this.running) return;
    const due = this.pending().filter((j) => j.at <= now());
    if (!due.length) return;
    this.running = true;
    try {
      for (const job of due) await this.run(job);
    } finally {
      this.running = false;
      this.changed();
    }
  }

  async run(job) {
    // Поки надсилався попередній, цей могли прибрати або перенести
    if (this.store.get('jobs', job.id) !== job || job.state !== 'wait' || job.at > now()) return;
    const doc = this.store.get('docs', job.doc);
    const target = this.store.get('targets', job.target);
    if (!doc || !target) { this.store.remove('jobs', job.id); this.save(); return; }
    const end = (state, error, title) => {
      if (state === 'sent') this.store.remove('jobs', job.id);
      else Object.assign(job, { state, error });
      this.save();
      this.notify(title, `${doc.regNo} · ${target.name}${error ? `. ${error}` : ''}`, doc.id);
    };
    if (doc.status !== 'published') { end('failed', 'Документ анульовано, тож його не надіслано.', 'Не надіслано'); return; }
    if (now() - job.at > LATE) { end('missed', job.error || `О ${when(job.at).slice(-5)} застосунок не працював.`, 'Пропущена публікація'); return; }
    if (target.kind !== 'webhook') { end('remind', '', 'Час публікувати'); return; }
    job.state = 'sending';
    this.save();
    try {
      await this.send(job);
      end('sent', '', 'Надіслано');
    } catch (e) {
      // Немає інтернету — спробувати ще, поки не минуло 15 хвилин
      if (e.offline) { Object.assign(job, { state: 'wait', error: e.message }); this.save(); } else end('failed', e.message, 'Не надіслано');
    }
  }
}

module.exports = { Scheduler };
