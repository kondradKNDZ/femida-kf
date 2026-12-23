/* Кадри: історія людей за кадровими документами, аудит і вивантаження таблиць в Excel */
(() => {
  const { esc, $, $$ } = UI;
  const Pages = UI.pages;
  const dt = Paper.dt;
  const ABOUT = 'Хто прийнятий, призначений, має догани, відсторонений чи звільнений — за вашим журналом і внесеними документами колег.';

  /** Таблиця в папку з документами; кнопка «Показати» відкриває її в провіднику. */
  UI.exportCsv = (what, btn) => UI.busy(btn, async () => {
    const r = await UI.call('exportCsv', { what });
    if (r) UI.toast(`Вивантажено рядків: ${r.count}. Файл збережено, його можна відкрити в Excel.`, { file: r.file });
  });
  UI.csvButton = () => `<button class="btn" data-csv>${UI.icon('save')}Вивантажити в Excel</button>`;
  UI.wireCsv = (root, what) => { const b = $('[data-csv]', root); if (b) b.onclick = () => UI.exportCsv(what, b); };

  const chips = (r) => [
    r.state === 'dismissed' ? '<span class="chip bad">звільнено</span>' : r.state === 'serving' ? '<span class="chip ok">на службі</span>' : '',
    r.reprimands.length ? `<span class="chip warn">догани: ${r.reprimands.length}</span>` : '',
    r.suspendedUntil ? `<span class="chip warn">відсторонено до ${esc(dt(r.suspendedUntil))}</span>` : '',
    r.blacklisted ? `<span class="chip bad">чорний список${r.blacklisted.until ? ` до ${esc(dt(r.blacklisted.until))}` : ''}</span>` : '',
  ].join('');
  const passport = (p) => (p ? `# ${esc(p)}` : '<span class="muted">без паспорта</span>');
  // Кнопка біля зауваження аудиту: відкрити документ, чужий запис або виправити
  const fixButton = (a, card) => {
    if (a.ext) return `<button class="btn sm ghost" data-ext="${esc(a.ext)}">${esc(a.regNo)}</button>`;
    if (a.docId) return `<button class="btn sm ghost" data-doc="${esc(a.docId)}">${esc(a.regNo)}</button>`;
    if (!a.fix) return '';
    if (a.fix.person) return `<button class="btn sm ghost" data-key="${esc(a.fix.person)}">Відкрити</button>`;
    if (!card) return `<button class="btn sm ghost" data-key="${esc(a.key)}">Виправити</button>`;
    if (a.fix.type && can(a.fix.type)) return `<button class="btn sm" data-fix="${esc(a.fix.type)}">${esc(a.fix.label)}</button>`;
    if (a.fix.passport) return '<button class="btn sm ghost" data-fix="passport">Дописати паспорт</button>';
    return '';
  };
  const issues = (list, withName) => (list.length
    ? `<div class="list">${list.map((a) => `<div class="entry"><span class="t"><b>${esc(withName ? a.name : a.regNo || 'Загалом')}</b><small>${esc(a.text)}</small></span>${fixButton(a, !withName)}</div>`).join('')}</div>`
    : '<p class="small muted">Розбіжностей не знайдено.</p>');
  const toDocs = (root) => {
    for (const b of $$('[data-doc]', root)) b.onclick = () => UI.go('doc', { id: b.dataset.doc });
    for (const b of $$('[data-key]', root)) b.onclick = () => UI.go('staff', { key: b.dataset.key });
  };
  const can = (type) => UI.state.catalogue.some((t) => t.key === type);

  // ───────── документи інших посадових осіб ─────────
  const KINDS = [
    ['hire', 'Прийняття на службу'], ['appoint', 'Призначення / переведення'], ['reprimand', 'Догана'], ['remark', 'Усне зауваження'], ['lift', 'Зняття стягнення'], ['cancel', 'Скасування стягнення'],
    ['suspend', 'Відсторонення'], ['dismiss', 'Звільнення'], ['blacklist', 'Внесення до чорного списку'], ['unblacklist', 'Виключення з чорного списку'], ['award', 'Нагорода'],
  ];
  const kindName = (k) => KINDS.find((x) => x[0] === k)?.[1] ?? k;
  const SHOW = { post: ['hire', 'appoint', 'reprimand', 'remark', 'suspend', 'dismiss'], level: ['reprimand'], hours: ['suspend'], days: ['blacklist'], ref: ['lift', 'cancel'] };
  const today = () => UI.localTime(Date.now()).slice(0, 10);

  /** Запис про документ, який підписав хтось інший. o — наявний запис або { name, passport } для нового. */
  UI.outsideModal = async (o = {}) => {
    let saved = false;
    const fresh = !o.id;
    await UI.modal({
      title: fresh ? 'Документ іншої посадової особи' : 'Змінити запис', wide: true,
      html: `<p class="small muted" style="margin-top:0">Для аудиту: документ підписано не в цьому застосунку, наприклад вашим колегою. Він потрапить лише в «Кадри», не в журнал і не в нумерацію.</p>
        <datalist id="dl-out">${UI.state.people.map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist>
        <label class="f"><span class="l">Що сталося <span class="req">*</span></span><select name="kind">${UI.opts(KINDS, o.kind ?? '', '— оберіть —')}</select></label>
        <div class="two"><label class="f"><span class="l">Ім’я та прізвище <span class="req">*</span></span><input name="name" maxlength="80" list="dl-out" value="${esc(o.name)}"></label>
        <label class="f"><span class="l">Паспорт</span><input name="passport" maxlength="10" inputmode="numeric" value="${esc(o.passport)}"></label></div>
        <div class="two"><label class="f"><span class="l">Дата документа <span class="req">*</span></span><input name="date" type="date" max="2099-12-31" value="${esc(o.date ? UI.localTime(o.date).slice(0, 10) : today())}"></label>
        <label class="f"><span class="l">Номер документа</span><input name="regNo" maxlength="40" placeholder="Напр.: НАК-015" value="${esc(o.regNo)}"></label></div>
        <label class="f"><span class="l">Хто підписав</span><input name="signer" maxlength="120" placeholder="Посада та ім’я" value="${esc(o.signer)}"></label>
        <label class="f" data-show="post"><span class="l" data-post>Посада</span><input name="post" maxlength="120" value="${esc(o.post)}"></label>
        <label class="f" data-show="level"><span class="l">Вид догани</span><select name="level">${UI.opts([['written', 'Письмова догана'], ['strict', 'Сувора догана']], o.level || 'written')}</select></label>
        <label class="f" data-show="hours"><span class="l">Строк, годин</span><input name="hours" type="number" min="1" max="720" value="${esc(o.hours ?? 72)}"></label>
        <label class="f" data-show="days"><span class="l">Строк, днів (0 — безстроково)</span><input name="days" type="number" min="0" max="3650" value="${esc(o.days ?? 0)}"></label>
        <label class="f" data-show="ref"><span class="l">Номер документа про стягнення</span><input name="ref" maxlength="40" placeholder="Напр.: НАК-012" value="${esc(o.ref)}"></label>
        <label class="f"><span class="l">Примітка</span><input name="note" maxlength="600" placeholder="Порушення, підстава, нагорода…" value="${esc(o.note)}"></label>`,
      onOpen: (b) => {
        const kind = $('[name=kind]', b);
        const sync = () => {
          for (const el of $$('[data-show]', b)) el.classList.toggle('hidden', !SHOW[el.dataset.show].includes(kind.value));
          $('[data-post]', b).textContent = ['hire', 'appoint'].includes(kind.value) ? 'Нова посада' : 'Посада особи на той момент';
        };
        kind.onchange = sync;
        sync();
        const [n, pp] = [$('[name=name]', b), $('[name=passport]', b)];
        n.oninput = () => { const known = UI.state.people.find((x) => x.name === n.value.trim()); if (known?.passport && !pp.value) pp.value = known.passport; };
      },
      onOk: async (b) => {
        const v = UI.read(b);
        // Сьогоднішній документ — з теперішнім часом, щоб у історії він ішов після вже підписаних сьогодні
        if (v.date === today() && (!o.date || UI.localTime(o.date).slice(0, 10) !== v.date)) v.date = Date.now();
        else if (o.date && UI.localTime(o.date).slice(0, 10) === v.date) v.date = o.date;
        const r = await UI.call('saveOutside', { id: o.id, ...v });
        if (!r) return false;
        saved = true;
        return true;
      },
    });
    return saved;
  };
  const editOutside = async (id) => {
    const r = await UI.call('registry');
    const o = r?.outside.find((x) => x.id === id);
    if (o && (await UI.outsideModal(o))) UI.redraw();
  };
  const importOutside = (btn) => UI.busy(btn, async () => {
    const r = await UI.call('importOutside');
    if (!r) return;
    const lines = [
      `Додано записів: ${r.added}.`, r.dup ? `Уже були раніше й пропущені: ${r.dup}.` : '',
      r.skippedCount ? `Не вдалося прочитати рядків: ${r.skippedCount}.` : '', r.more ? `Таблиця довша за 2000 рядків: решту (${r.more}) не прочитано.` : '',
    ].filter(Boolean);
    await UI.modal({
      title: 'Таблицю прочитано', ok: 'Добре', cancel: '',
      html: `${lines.map((x) => `<p>${esc(x)}</p>`).join('')}${r.skipped.length ? `<div class="list">${r.skipped.map((x) => `<div class="entry"><span class="no">рядок ${x.line}</span><span class="t"><small>${esc(x.why)}</small></span></div>`).join('')}</div>` : ''}`,
    });
    UI.redraw();
  });
  const outsideList = (list) => `<div class="group"><h2>Документи інших посадових осіб</h2></div>
    <p class="small muted" style="margin:-4px 0 12px">Для перевірки всього складу: внесіть документи колег вручну або завантажте таблицею (Excel чи Google Таблиці, збережені як CSV). Вони враховуються в історії й аудиті, але не потрапляють у журнал.</p>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:12px"><button class="btn" data-out-new>${UI.icon('plus')}Додати документ</button><button class="btn" data-out-import>${UI.icon('save')}Завантажити таблицю</button><button class="btn ghost" data-out-sample>Зразок таблиці</button></div>
    ${list.length ? `<div class="list">${list.slice(0, 50).map((o) => `<div class="entry"><span class="no">${esc(o.regNo || 'без номера')}</span><span class="t"><b>${esc(kindName(o.kind))}: ${esc(o.name)}</b><small>${esc([dt(o.date), o.signer ? `підписав ${o.signer}` : '', o.post, o.note].filter(Boolean).join(' · '))}</small></span><button class="btn sm" data-ext="${esc(o.id)}">Змінити</button><button class="btn sm ghost" data-ext-drop="${esc(o.id)}" title="Видалити" aria-label="Видалити">${UI.icon('bin')}</button></div>`).join('')}</div>${list.length > 50 ? `<p class="small muted">І ще ${list.length - 50}: вони теж ураховані.</p>` : ''}` : ''}`;
  const wireOutside = (root) => {
    const n = $('[data-out-new]', root);
    if (n) n.onclick = async () => { if (await UI.outsideModal()) UI.redraw(); };
    const i = $('[data-out-import]', root);
    if (i) i.onclick = () => importOutside(i);
    const t = $('[data-out-sample]', root);
    if (t) t.onclick = () => UI.busy(t, async () => { const r = await UI.call('outsideTemplate'); if (r) UI.toast('Зразок таблиці збережено. Заповніть його в Excel і збережіть як CSV.', { file: r.file }); });
    for (const b of $$('[data-ext]', root)) b.onclick = () => editOutside(b.dataset.ext);
    for (const b of $$('[data-ext-drop]', root)) {
      b.onclick = async () => {
        if (!(await UI.confirm('Видалити запис?', 'Його приберуть з історії й аудиту. Ваш журнал не зміниться.', 'Видалити', true))) return;
        const r = await UI.call('removeOutside', { id: b.dataset.extDrop });
        if (r === undefined) return;
        UI.redraw();
        UI.undoToast(r);
      };
    }
  };

  Pages.staff = async (root, { key } = {}) => {
    if (key) { await person(root, key); return; }
    const r = await UI.call('registry');
    if (!r) return;
    if (!r.people.length) {
      root.innerHTML = head() + UI.empty('Кадрових документів ще немає', 'Тут з’явиться кожна людина, щодо якої ви підписали прийняття, призначення, догану, відсторонення, звільнення, чорний список чи нагороду.') + outsideList(r.outside);
      wireOutside(root);
      return;
    }
    root.innerHTML = `${head(UI.csvButton())}<div class="tools"><input type="search" placeholder="Ім’я, паспорт або посада" aria-label="Пошук"></div><div class="list" data-people></div>
      <div class="group"><h2>Аудит</h2></div><p class="small muted" style="margin:-4px 0 12px">Місця, де записи журналу не сходяться. Це підказка для перевірки, а не висновок.</p><div data-audit>${issues(r.audit, true)}</div>
      ${outsideList(r.outside)}`;
    UI.wireCsv(root, 'registry');
    const [q, box] = [$('input', root), $('[data-people]', root)];
    const draw = () => {
      box.innerHTML = r.people.filter((p) => UI.hasText(q.value, p.name, p.passport, p.position)).map((p) => `<button class="entry" data-key="${esc(p.key)}"><span class="no">${passport(p.passport)}</span><span class="t"><b>${esc(p.name)}</b><small>${esc([p.position || 'посада невідома', `подій: ${p.events}`, p.issues ? `зауважень: ${p.issues}` : ''].filter(Boolean).join(' · '))}</small></span>${chips(p)}</button>`).join('')
        || UI.empty('Нічого не знайдено', 'Змініть пошук.');
      for (const b of $$('[data-key]', box)) b.onclick = () => UI.go('staff', { key: b.dataset.key });
    };
    q.oninput = draw;
    draw();
    toDocs($('[data-audit]', root));
    wireOutside(root);
  };
  const head = (right = '') => UI.head('Кадри', ABOUT, right);

  // ───────── дії з карточки: документ із уже підставленою людиною ─────────
  const ACTIONS = [
    { type: 'hr_reprimand', label: 'Догана', when: (p) => p.state !== 'dismissed', input: (p, who) => ({ person: who, from: p.postKey, kind: 'written', had: Math.min(3, Math.floor(p.points)) }) },
    { type: 'hr_lift', label: 'Зняти догану', when: (p) => p.reprimands.length > 0, input: (p, who) => { const r = p.reprimands.at(-1); return { action: 'lift', person: who, kind: r.level, repNo: r.regNo }; } },
    { type: 'hr_appoint', label: 'Призначити / перевести', when: (p) => p.state !== 'dismissed', input: (p, who) => ({ person: who, from: p.postKey }) },
    { type: 'hr_suspend', label: 'Відсторонити', when: (p) => p.state !== 'dismissed' && !p.suspendedUntil, input: (p, who) => ({ person: who, from: p.postKey }) },
    { type: 'hr_dismiss', label: 'Звільнити', when: (p) => p.state !== 'dismissed', input: (p, who) => ({ person: who, from: p.postKey }) },
    { type: 'hr_hire', label: 'Прийняти на службу', when: (p) => p.state !== 'serving', input: (p, who) => ({ person: who }) },
    { type: 'ukz_award', label: 'Нагородити', when: (p) => p.state !== 'dismissed', input: (p, who) => ({ recipient: who, place: p.position }) },
    { type: 'nak_blacklist', label: 'До чорного списку', when: (p) => !p.blacklisted, input: (p, who) => ({ person: who }) },
    { type: 'nak_unblacklist', label: 'З чорного списку', when: (p) => Boolean(p.blacklisted), input: (p, who) => ({ person: who }) },
  ];
  const open = (p, type, extra = {}) => {
    const a = ACTIONS.find((x) => x.type === type);
    const who = { name: p.name, passport: p.passport };
    UI.go('edit', { type, input: { ...a.input(p, who), ...extra } });
  };

  async function person(root, key) {
    const p = await UI.call('registryPerson', { key });
    if (!p) { UI.go('staff'); return; }
    const info = [p.position ? `Посада: ${p.position}` : p.lastPosition ? `Остання посада: ${p.lastPosition}` : '', p.passport ? `паспорт № ${p.passport}` : 'паспорт не вказано'].filter(Boolean).join(' · ');
    const acts = ACTIONS.filter((a) => can(a.type) && a.when(p));
    root.innerHTML = `${UI.head(p.name, info, `<button class="btn ghost" data-back>${UI.icon('back')}До списку</button>`)}
      <div class="row" style="gap:8px;margin-bottom:6px;flex-wrap:wrap">${chips(p)}${p.reprimands.map((x) => (x.ext ? `<button class="btn sm ghost" data-ext="${esc(x.ext)}">${esc(x.name)} ${esc(x.regNo)}</button>` : `<button class="btn sm ghost" data-doc="${esc(x.docId)}">${esc(x.name)} ${esc(x.regNo)}</button>`)).join('')}</div>
      <div class="group"><h2>Новий документ про цю людину</h2></div>
      <div class="row" style="gap:8px;flex-wrap:wrap">${acts.map((a) => `<button class="btn" data-act="${esc(a.type)}">${esc(a.label)}</button>`).join('')}<button class="btn ghost" data-out>${UI.icon('plus')}Документ іншої посадової особи</button></div>
      ${acts.length ? '' : '<p class="small muted">Ваша посада кадрових документів щодо цієї людини не видає. Можна внести документ, який підписав хтось інший.</p>'}
      <div class="group"><h2>Історія</h2></div><div class="list">${p.history.map((h) => `<button class="entry" ${h.ext ? `data-ext="${esc(h.ext)}"` : `data-doc="${esc(h.docId)}"`}><span class="no">${esc(h.regNo)}</span><span class="t"><b>${esc(h.label)}</b><small>${esc([dt(h.date), h.signer ? `підписав ${h.signer}` : '', h.text].filter(Boolean).join(' · '))}</small></span>${h.annulled ? '<span class="chip bad">анульовано, не враховано</span>' : ''}${h.ext ? '<span class="chip">інша посадова особа</span>' : ''}</button>`).join('')}</div>
      <div class="group"><h2>Аудит</h2></div>${issues(p.audit, false)}`;
    $('[data-back]', root).onclick = () => UI.go('staff');
    for (const b of $$('[data-act]', root)) b.onclick = () => open(p, b.dataset.act);
    $('[data-out]', root).onclick = async () => { if (await UI.outsideModal({ name: p.name, passport: p.passport })) UI.redraw(); };
    for (const b of $$('[data-ext]', root)) b.onclick = () => editOutside(b.dataset.ext);
    for (const b of $$('[data-fix]', root)) {
      b.onclick = async () => {
        if (b.dataset.fix !== 'passport') {
          const fix = p.audit.find((a) => a.fix?.type === b.dataset.fix)?.fix ?? {};
          open(p, b.dataset.fix, fix.ground ? { ground: fix.ground } : {});
          return;
        }
        const book = p.personId && UI.state.people.find((x) => x.id === p.personId);
        if (book) { if (await UI.personModal(book)) { await UI.refresh(); UI.redraw(); } return; }
        UI.toast('Цієї людини немає в довіднику «Люди». Додайте її там із паспортом, і реєстр підхопить його за ім’ям.');
      };
    }
    toDocs(root);
  }
})();
