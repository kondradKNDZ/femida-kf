/* Редактор: форма ліворуч, живий бланк праворуч. Чернетка зберігається сама */
(() => {
  const { esc, $, $$ } = UI;
  let current = null;

  /** Незбережене — у чернетку (перехід на іншу сторінку). */
  UI.leaveEditor = async () => {
    const e = current;
    current = null;
    if (!e) return;
    clearTimeout(e.timer);
    clearTimeout(e.saver);
    e.closed = true;
    e.watch?.disconnect();
    await e.saving;
    if (e.dirty) await UI.ask('saveDraft', payload(e));
  };
  window.addEventListener('beforeunload', () => { if (current?.dirty) window.femida.flush(payload(current)); });

  const payload = (e) => ({ id: e.draftId, type: e.def.key, input: e.input, options: e.options });

  /** start: { type, input?, options?, draftId?, pcase? } */
  UI.editor = (root, start) => {
    const def = UI.state.catalogue.find((t) => t.key === start.type);
    if (!def) { UI.toast('Цей документ ваша посада не видає.', { bad: true }); UI.go('create'); return; }
    const e = { def, input: structuredClone(start.input ?? {}), options: { stamps: [], ...structuredClone(start.options ?? {}) }, draftId: start.draftId ?? null, dirty: false, closed: false, seq: 0, rev: 0, last: null, saving: null };
    if (start.pcase) e.options.pcase = start.pcase;
    // Новий документ — зі збереженим зразком розташування
    if (!start.draftId && !('layout' in e.options)) e.options.layout = structuredClone(UI.state.layouts[def.key] ?? null);
    current = e;

    root.innerHTML = `<div class="work">
      <section class="card pane"><div class="top"><button class="btn sm ghost" data-back title="До каталогу" aria-label="До каталогу">${UI.icon('back')}</button><h2>${esc(def.title)}</h2><span class="chip">${esc(def.index)}</span></div>
        <div class="scroll" data-form><p class="small muted" style="margin-bottom:16px">${esc(def.law)}</p><div data-fields></div><details class="more"><summary>Номер, печатка, штампи</summary><div data-req></div></details>
          <details class="more"${e.options.override?.on ? ' open' : ''}><summary>Правити готовий текст вручну</summary><div data-over></div></details></div>
        <div class="bot"><div class="note" data-note></div><button class="btn pri" data-sign>${UI.icon('pen')}Підписати</button></div></section>
      <section class="card pane desk"><div class="sheetbar" data-bar></div><div class="scroll" data-desk></div></section></div>`;
    const desk = $('[data-desk]', root);
    // Штампи на бланку: рядки параметрів, чиє зображення ще є в довіднику
    const alive = () => e.options.stamps.filter((s) => UI.state.stamps.some((x) => x.id === s.id));
    const note = $('[data-note]', root);

    const changed = () => {
      e.dirty = true;
      clearTimeout(e.timer); clearTimeout(e.saver);
      e.timer = setTimeout(draw, 140);
      e.saver = setTimeout(saveDraft, 900);
    };
    // Збереження йдуть одне за одним: інакше два перші створили б дві чернетки
    const saveDraft = () => {
      e.saving = Promise.resolve(e.saving).then(async () => {
        if (e.closed || !e.dirty) return;
        e.dirty = false;
        const r = await UI.ask('saveDraft', payload(e));
        if (r.ok) e.draftId = r.value.id;
      });
      return e.saving;
    };

    const paint = () => {
      const top = desk.scrollTop;
      e.last.doc.layout = e.options.layout;
      alive().forEach((s, i) => { if (e.last.doc.stamps[i]) Object.assign(e.last.doc.stamps[i], { page: s.page, x: s.x, y: s.y, w: s.w }); });
      Paper.show(desk, e.last.doc);
      desk.scrollTop = top;
      arranger.refresh();
    };
    const arranger = UI.arranger(desk, $('[data-bar]', root), {
      layout: () => e.options.layout, setLayout: (x) => { e.options.layout = x; e.rev += 1; },
      stamps: alive, stamp: (i) => alive()[i], setStamp: (i, patch) => { if (alive()[i]) Object.assign(alive()[i], patch); },
      dropStamp: (i) => { e.options.stamps.splice(e.options.stamps.indexOf(alive()[i]), 1); e.last.doc.stamps.splice(i, 1); },
      paint: () => paint(), changed: () => { requisites($('[data-req]', root), e, changed); changed(); },
      wide: () => $('.work', root).classList.toggle('wide'),
      template: async (layout) => {
        const r = await UI.call('saveTemplate', { type: def.key, layout });
        if (r === undefined) return;
        await UI.refresh();
        UI.toast(r ? 'Нові документи цього виду матимуть таке розташування.' : 'Нові документи цього виду матимуть стандартний вигляд.');
      },
    });
    async function draw() {
      const seq = (e.seq += 1);
      const { rev } = e;
      const r = await UI.ask('preview', { type: def.key, input: e.input, options: e.options });
      if (seq !== e.seq || e.closed) return;
      if (!r.ok) { note.className = 'note warn'; note.textContent = r.error; return; }
      e.last = r.value;
      // Розташування після перевірки (без посилань), якщо тим часом нічого не рухали
      if (rev === e.rev && !arranger.busy()) e.options.layout = r.value.doc.layout;
      if (!arranger.busy()) paint();
      note.className = `note ${r.value.missing || r.value.law ? 'warn' : 'ok'}`;
      note.textContent = r.value.missing ?? r.value.law ?? 'Усе заповнено, можна підписувати.';
      const no = $('[name=regNo]', root);
      if (no) no.placeholder = r.value.nextNo;
    }

    UI.form($('[data-fields]', root), def.fields, e.input, changed);
    requisites($('[data-req]', root), e, changed);
    override($('[data-over]', root), e, changed);
    let width = 0;
    e.watch = new ResizeObserver(() => requestAnimationFrame(() => { if (e.last && !e.closed && desk.clientWidth !== width && !arranger.busy()) { width = desk.clientWidth; paint(); } }));
    e.watch.observe(desk);
    document.fonts.ready.then(() => { if (e.last && !e.closed && !arranger.busy()) paint(); });

    $('[data-back]', root).onclick = () => UI.go('create');
    $('[data-sign]', root).onclick = (ev) => UI.busy(ev.currentTarget, () => sign(e, root));
    draw();
  };

  async function sign(e, root) {
    clearTimeout(e.saver);
    await e.saving;
    const send = (force) => UI.ask('sign', { ...payload(e), draftId: e.draftId, force });
    let r = await send(false);
    if (!r.ok && r.law) {
      if (!(await UI.confirm('Є зауваження', r.error, 'Усе одно підписати'))) return;
      r = await send(true);
    }
    if (!r.ok) {
      UI.toast(r.error, { bad: true });
      // Показати поле, якого бракує
      const f = e.def.fields.find((x) => x.label && r.error.includes(`«${x.label}»`));
      const el = f && $(`[data-fields] > [data-k="${f.k}"]`, root);
      if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); $('input, select, textarea', el)?.focus({ preventScroll: true }); }
      return;
    }
    e.dirty = false;
    e.closed = true;
    await UI.refresh();
    UI.toast('Документ підписано.');
    UI.go('doc', { id: r.value.id });
  }

  // ───────── номер, затвердження, печатка, штампи ─────────
  function requisites(box, e, changed) {
    const { stamps, pcases, people } = UI.state;
    const bosses = people.filter((p) => ['gp', 'gp_dep'].includes(p.position));
    box.innerHTML = `
      ${e.def.approval ? `<label class="f"><span class="l">Хто затвердив (Генеральний прокурор або заступник) <span class="req">*</span></span><input name="approver" maxlength="80" list="dl-boss" value="${esc(e.options.approver)}"><datalist id="dl-boss">${bosses.map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist></label>` : ''}
      <label class="f"><span class="l">Реєстраційний номер</span><input name="regNo" maxlength="40" placeholder="${esc(e.last?.nextNo)}" value="${esc(e.options.regNo)}"><span class="h">Порожньо — наступний по порядку. Впишіть свій, і далі рахунок піде від нього.</span></label>
      ${UI.state.settings.side === 'ogp' && pcases.length ? `<label class="f"><span class="l">Справа прокуратури</span><select name="pcase">${UI.opts(pcases.map((c) => [c.id, `${c.no ? `${c.no} — ` : ''}${c.title}`]), e.options.pcase, '— без справи —')}</select></label>` : ''}
      <label class="f"><span class="l">Печатка</span><select name="seal">${UI.opts(stamps.map((s) => [s.id, s.name]), e.options.seal, 'З мого профілю')}</select></label>
      <div class="f"><span class="l">Додаткові штампи</span>${e.options.stamps.map((s, i) => {
        const x = stamps.find((y) => y.id === s.id);
        return x ? `<div class="stampline"><img src="${esc(x.image)}" alt=""><span>${esc(x.name)}</span><input type="range" min="2" max="95" value="${Number(s.w)}" data-w="${i}" aria-label="Розмір"><button type="button" class="btn sm ghost" data-del="${i}" title="Прибрати" aria-label="Прибрати">${UI.icon('bin')}</button></div>` : '';
      }).join('')}
      ${stamps.length ? `<select data-stamp>${UI.opts(stamps.map((s) => [s.id, s.name]), '', '+ Поставити штамп')}</select><span class="h">Перетягніть штамп мишею в потрібне місце на бланку.</span>` : '<span class="h">Завантажте штампи в розділі «Підпис і печатки» — вони з’являться тут.</span>'}</div>`;
    for (const el of $$('[name]', box)) el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => { e.options[el.name] = el.value; changed(); });
    for (const el of $$('[data-w]', box)) el.oninput = () => { e.options.stamps[el.dataset.w].w = Number(el.value); changed(); };
    for (const el of $$('[data-del]', box)) el.onclick = () => { e.options.stamps.splice(el.dataset.del, 1); requisites(box, e, changed); changed(); };
    const add = $('[data-stamp]', box);
    if (add) add.onchange = () => { e.options.stamps.push({ id: add.value, page: 99, x: 38, y: 68, w: 20 }); requisites(box, e, changed); changed(); };
  }

  // ───────── ручна правка ─────────
  function override(box, e, changed) {
    const o = e.options.override;
    box.innerHTML = o?.on
      ? `<p class="small muted" style="margin-bottom:12px">Бланк бере текст звідси. Зміни у формі вище на нього вже не впливають. Абзаци — через порожній рядок, жирний — **так**.</p>
        <label class="f"><span class="l">Шапка: назва документа</span><input name="head1" maxlength="80" value="${esc(o.head1)}"></label>
        <label class="f"><span class="l">Шапка: другий рядок</span><input name="head2" maxlength="120" value="${esc(o.head2)}"></label>
        <label class="f"><span class="l">Назва</span><input name="title" value="${esc(o.title)}"></label>
        <label class="f"><span class="l">Текст</span><textarea name="body" rows="18">${esc(o.body)}</textarea></label>
        <label class="f"><span class="l">Посада під підписом</span><input name="signerTitle" maxlength="120" value="${esc(o.signerTitle)}"></label>
        <div class="f"><button type="button" class="btn sm" data-off>Повернути текст із форми</button></div>`
      : '<p class="small muted" style="margin-bottom:12px">Заповніть форму, а тоді змініть у готовому тексті будь-яке слово — наприклад, якщо оновився закон.</p><div class="f"><button type="button" class="btn sm" data-on>Правити текст</button></div>';
    const on = $('[data-on]', box);
    if (on) on.onclick = async () => {
      // Найсвіжіший текст форми, а не той, що встиг намалюватися
      const r = await UI.ask('preview', { type: e.def.key, input: e.input, options: e.options });
      if (!r.ok) { UI.toast(r.error, { bad: true }); return; }
      if (r.value.missing) { UI.toast(`Спершу заповніть форму. ${r.value.missing}`, { bad: true }); return; }
      e.options.override = { on: true, ...r.value.auto };
      override(box, e, changed);
      changed();
    };
    const off = $('[data-off]', box);
    if (off) off.onclick = async () => {
      if (!(await UI.confirm('Повернути текст із форми?', 'Ручні зміни в тексті зникнуть.', 'Повернути'))) return;
      e.options.override = null;
      override(box, e, changed);
      changed();
    };
    for (const el of $$('[name]', box)) el.oninput = () => { o[el.name] = el.value; changed(); };
  }
})();
