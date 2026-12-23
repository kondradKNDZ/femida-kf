/* Бібліотека зразків: пошук, обране, власні зразки, надсилання, рішення власника */
(() => {
  const { esc, $, $$ } = UI;
  const Pages = UI.pages;
  const ABOUT = 'Зразки документів від інших людей. Оберіть, додайте своє й підпишіть.';
  const day = (t) => Paper.dt(t).split(/[ ,]/)[0];
  const line = (...xs) => xs.filter(Boolean).map(esc).join(' · ');
  // Вкладка й пошук лишаються, коли людина повертається від зразка
  const filter = (who) => ({ q: '', who, form: '', type: '', days: '', sort: 'top' });
  const view = { tab: 'all', all: filter('mine'), fav: filter('') };
  const STATUS = { queue: ['warn', 'чекає на перевірку'], hold: ['warn', 'вирішує власник'], published: ['ok', 'у бібліотеці'], rejected: ['bad', 'відхилено'] };

  /** Вхід через Discord; повертає true, якщо вдалося. */
  const signIn = async () => {
    UI.toast('Підтвердьте вхід у браузері.');
    return (await UI.call('libraryLogin')) !== undefined;
  };
  /** Скарга чи «Корисно» — лише після входу: спершу спитати. */
  const signedIn = async () => {
    if (UI.state.signedIn) return true;
    if (!(await UI.confirm('Увійдіть через Discord', 'Бібліотека дізнається лише ваше ім’я. Прав на серверах вона не отримує.', 'Увійти')) || !(await signIn())) return false;
    await UI.refresh();
    return true;
  };

  /** Бланк у панелі: перемальовується, коли змінюється ширина чи завантажилися шрифти. */
  function sheet(desk, get) {
    let width = 0;
    const paint = () => {
      const d = get();
      if (!d || !desk.isConnected) return;
      const top = desk.scrollTop;
      Paper.show(desk, d);
      desk.scrollTop = top;
    };
    document.fonts.ready.then(paint);
    new ResizeObserver(() => requestAnimationFrame(() => { if (desk.clientWidth !== width) { width = desk.clientWidth; paint(); } })).observe(desk);
    return paint;
  }

  // ───────── список ─────────
  Pages.library = async (root) => {
    root.innerHTML = `${UI.head('Бібліотека', ABOUT)}<p class="muted">Завантажую…</p>`;
    const data = await UI.call('library', view.all);
    if (!data || !root.isConnected) return;
    const mine = data.signedIn && !data.error ? await UI.ask('mySamples') : null;
    const me = mine?.ok ? mine.value : null;
    const desk = me?.owner ? await UI.call('libraryDesk') : null;
    if (!root.isConnected) return;
    const tabs = [['all', 'Усі зразки'], ['fav', 'Обране', data.favs.length], ['mine', 'Мої'], ...(desk ? [['desk', 'На рішення', desk.items.length]] : [])];
    if (!tabs.some(([k]) => k === view.tab)) view.tab = 'all';
    root.innerHTML = `${UI.head('Бібліотека', ABOUT, `<button class="btn" data-mine>${UI.icon('share')}Поділитися своїм</button>`)}
      <div class="tabs">${tabs.map(([k, name, n]) => `<button class="nav" data-tab="${k}">${name}${n ? `<i>${n}</i>` : ''}</button>`).join('')}</div><div data-body></div>`;
    const body = $('[data-body]', root);
    const draw = () => {
      for (const b of $$('[data-tab]', root)) b.classList.toggle('on', b.dataset.tab === view.tab);
      if (view.tab === 'all') shelf(body, data);
      if (view.tab === 'fav') cards(body, data.favs);
      if (view.tab === 'mine') own(body, me, data.error || (mine && !mine.ok && UI.state.signedIn ? mine.error : ''));
      if (view.tab === 'desk') ruling(body, desk);
    };
    for (const b of $$('[data-tab]', root)) b.onclick = () => { view.tab = b.dataset.tab; draw(); };
    $('[data-mine]', root).onclick = pickDoc;
    draw();
  };

  const offline = (root, error) => {
    root.innerHTML = UI.empty('Не вдалося відкрити', error, '<button class="btn" data-again>Спробувати ще раз</button>');
    $('[data-again]', root).onclick = () => UI.redraw();
  };

  // ───────── фільтри ─────────
  const PERIOD = [['7', 'За тиждень'], ['30', 'За місяць'], ['365', 'За рік']];
  const SORT = { top: (a, b) => b.taken - a.taken || b.at - a.at, new: (a, b) => b.at - a.at, name: (a, b) => a.title.localeCompare(b.title, 'uk') };
  const SHELF_SORT = [['top', 'Спершу популярні'], ['useful', 'Спершу корисні'], ['new', 'Спершу нові']];
  const unique = (rows, key, name) => [...new Map(rows.map((x) => [x[key], x[name]]))].sort((a, b) => a[1].localeCompare(b[1], 'uk'));
  const TOOLS = `<div class="tools filters"><input type="search" placeholder="Назва, опис або автор" aria-label="Пошук"><select data-f="who" aria-label="Хто видає"></select><select data-f="form" aria-label="Форма"></select><select data-f="type" aria-label="Вид документа"></select><select data-f="days" aria-label="Коли додано"></select><select data-f="sort" aria-label="Порядок"></select></div>
    <p class="row small muted found"><span data-count></span><button class="btn sm ghost" data-reset>Скинути фільтри</button></p><div class="tiles"></div>`;
  const whoList = (f) => UI.opts([['mine', 'Для моєї посади'], ...Object.entries(UI.state.meta.sides).map(([k, x]) => [k, x.name])], f.who, 'Усі органи');
  const filtered = (f) => Boolean(f.q || f.who || f.form || f.type || f.days);
  const tile = (x, fav) => {
    const { sides } = UI.state.meta;
    return `<button class="card tile" data-id="${esc(x.id)}"><span class="row"><span class="chip">${esc(x.form)}</span>${x.mine ? '' : `<span class="chip dim">${esc(x.sides.map((k) => sides[k].name).join(', '))}</span>`}${x.fav && !fav ? '<span class="chip ok">в обраному</span>' : ''}</span><b>${esc(x.title)}</b>${x.note ? `<span class="about">${esc(x.note)}</span>` : ''}<small>${line(x.typeName, x.author, x.taken ? `взяли: ${x.taken}` : '', x.useful ? `корисно: ${x.useful}` : '', day(x.at))}</small></button>`;
  };
  /** Пошук і списки; change(ключ) — після зміни фільтра. */
  function tools(root, f, change) {
    root.innerHTML = TOOLS;
    $('input', root).value = f.q;
    $('input', root).oninput = (e) => { f.q = e.target.value; change('q'); };
    for (const el of $$('[data-f]', root)) el.onchange = () => { f[el.dataset.f] = el.value; change(el.dataset.f); };
    $('[data-reset]', root).onclick = () => { Object.assign(f, { q: '', who: '', form: '', type: '', days: '' }); $('input', root).value = ''; change('reset'); };
  }

  /** Усі зразки: сторінками з сервера. Фільтри відбирає сервер, тож у списках — усе, що видає обраний орган. */
  function shelf(root, data) {
    if (data.error) { offline(root, data.error); return; }
    const f = view.all;
    let { items: rows, next, options } = data;
    let seq = 0;
    let timer = 0;
    Object.assign(f, data.filters);
    // Порядок «За назвою» є лише в обраному: тут його замінює типовий
    if (!SHELF_SORT.some(([k]) => k === f.sort)) f.sort = 'top';
    tools(root, f, (key) => {
      clearTimeout(timer);
      box.classList.add('busy');
      // Текст — коли людина зупинилася, решта — одразу
      timer = setTimeout(() => load(false), key === 'q' ? 300 : 0);
    });
    root.insertAdjacentHTML('beforeend', '<p class="loadmore hidden"><button class="btn" data-more>Показати ще</button></p>');
    const box = $('.tiles', root);
    const more = $('[data-more]', root);
    const draw = () => {
      const lists = { who: whoList(f), form: UI.opts(options.forms, f.form, 'Усі форми'), type: UI.opts(options.types, f.type, 'Усі види'), days: UI.opts(PERIOD, f.days, 'За весь час'), sort: UI.opts(SHELF_SORT, f.sort) };
      for (const el of $$('[data-f]', root)) el.innerHTML = lists[el.dataset.f];
      $('[data-count]', root).textContent = rows.length ? `Показано: ${rows.length}${next ? ', є ще' : ''}` : '';
      $('[data-reset]', root).classList.toggle('hidden', !filtered(f));
      box.classList.remove('busy');
      if (!rows.length && !next) {
        box.innerHTML = filtered(f) ? UI.empty('Нічого не знайдено', 'Змініть пошук або скиньте фільтри.') : UI.empty('Зразків ще немає', 'Поділіться своїм документом, і він з’явиться першим.');
      } else if (!rows.length) {
        box.innerHTML = UI.empty('Тут нічого не знайдено', 'Серед переглянутих зразків немає таких. Натисніть «Показати ще», щоб шукати далі.');
      } else {
        box.innerHTML = rows.map((x) => tile(x)).join('');
        for (const b of $$('[data-id]', box)) b.onclick = () => UI.go('sample', { id: b.dataset.id });
      }
      more.parentElement.classList.toggle('hidden', !next);
    };
    /** Перша сторінка за фільтрами або наступна (add). Пізніша відповідь перекриває ранішу. */
    const load = async (add) => {
      const n = (seq += 1);
      const r = await UI.ask('libraryPage', { ...f, after: add ? next : '' });
      if (n !== seq || !root.isConnected) return;
      box.classList.remove('busy');
      if (!r.ok) { UI.toast(r.error, { bad: true }); return; }
      Object.assign(f, r.value.filters);
      ({ next, options } = r.value);
      // На стику сторінок зразок міг зрушити: без повторів
      rows = add ? [...rows, ...r.value.items.filter((x) => !rows.some((y) => y.id === x.id))] : r.value.items;
      draw();
    };
    more.onclick = () => UI.busy(more, () => load(true));
    draw();
  }

  /** Обране: усе вже на цьому комп’ютері, тож відбирається тут і працює без інтернету. */
  function cards(root, rows) {
    if (!rows.length) {
      root.innerHTML = UI.empty('Обраного ще немає', 'Відкрийте зразок і натисніть «В обране». Він працюватиме й без інтернету.');
      return;
    }
    const f = view.fav;
    const has = {
      who: (x) => !f.who || (f.who === 'mine' ? x.mine : x.sides.includes(f.who)), form: (x) => !f.form || x.label === f.form, type: (x) => !f.type || x.type === f.type,
      days: (x) => !f.days || x.at > Date.now() - f.days * 864e5, q: (x) => UI.hasText(f.q, x.title, x.note, x.typeName, x.form, x.author),
    };
    const draw = () => {
      // У списках лише те, що є серед зразків обраного органу (а види — ще й обраної форми)
      const near = rows.filter(has.who);
      if (!near.some(has.form)) f.form = '';
      const kinds = near.filter(has.form);
      if (!kinds.some(has.type)) f.type = '';
      if (!SORT[f.sort]) f.sort = 'top';
      const lists = {
        who: whoList(f), form: UI.opts(unique(near, 'label', 'form'), f.form, 'Усі форми'),
        type: UI.opts(unique(kinds, 'type', 'typeName'), f.type, 'Усі види'), days: UI.opts(PERIOD, f.days, 'За весь час'), sort: UI.opts([['top', 'Спершу популярні'], ['new', 'Спершу нові'], ['name', 'За назвою']], f.sort),
      };
      for (const el of $$('[data-f]', root)) el.innerHTML = lists[el.dataset.f];
      const found = rows.filter((x) => Object.values(has).every((ok) => ok(x))).sort(SORT[f.sort]);
      $('[data-count]', root).textContent = `Знайдено: ${found.length}`;
      $('[data-reset]', root).classList.toggle('hidden', !filtered(f));
      box.innerHTML = found.slice(0, 200).map((x) => tile(x, true)).join('');
      for (const b of $$('[data-id]', box)) b.onclick = () => UI.go('sample', { id: b.dataset.id });
    };
    tools(root, f, draw);
    const box = $('.tiles', root);
    draw();
  }

  function own(root, me, error) {
    if (error) { offline(root, error); return; }
    if (!me) {
      root.innerHTML = UI.empty('Увійдіть, щоб ділитися', 'Бібліотека дізнається лише ваше ім’я в Discord. Прав на серверах вона не отримує.', '<button class="btn pri" data-in>Увійти через Discord</button>');
      const b = $('[data-in]', root);
      b.onclick = () => UI.busy(b, async () => { if (await signIn()) UI.redraw(); });
      return;
    }
    root.innerHTML = `<p class="row small muted" style="margin-bottom:14px">Ви ввійшли як ${esc(me.author)}<button class="btn sm ghost" data-out>Вийти</button></p>
      ${me.items.length ? `<div class="list">${me.items.map((x) => `<div class="entry"><div class="t"><b>${esc(x.title)}</b><small>${line(x.typeName, `взяли: ${x.taken}`, day(x.at))}${x.reason ? `<br>${esc(x.reason)}` : ''}</small></div><span class="chip ${STATUS[x.status][0]}">${STATUS[x.status][1]}</span><button class="btn sm ghost" data-del="${esc(x.id)}" title="Прибрати" aria-label="Прибрати">${UI.icon('bin')}</button></div>`).join('')}</div>` : UI.empty('Ви ще нічим не поділилися', 'Натисніть «Поділитися своїм» і оберіть документ із журналу.')}`;
    $('[data-out]', root).onclick = async () => { await UI.call('libraryLogout'); UI.redraw(); };
    for (const b of $$('[data-del]', root)) {
      b.onclick = async () => {
        if (!(await UI.confirm('Прибрати зразок із бібліотеки?', 'Ті, хто вже додав його в обране, зможуть ним користуватися.', 'Прибрати', true))) return;
        if ((await UI.call('removeSample', { id: b.dataset.del })) !== undefined) UI.redraw();
      };
    }
  }

  async function pickDoc() {
    const docs = UI.state.docs.filter((d) => UI.state.catalogue.some((t) => t.key === d.type)).slice(0, 100);
    if (!docs.length) { UI.toast('Спершу підпишіть документ: тоді ним можна поділитися.'); return; }
    let id = null;
    await UI.modal({
      title: 'Чим поділитися?', ok: 'Закрити', cancel: '', html: `<div class="list">${docs.map((d) => `<button type="button" class="entry" data-id="${esc(d.id)}"><span class="no">${esc(d.regNo)}</span><span class="t"><b>${esc(d.title || d.typeName)}</b></span></button>`).join('')}</div>`,
      onOpen: (b, close) => { for (const x of $$('[data-id]', b)) x.onclick = () => { id = x.dataset.id; close(true); }; },
    });
    if (id) UI.go('share', { id });
  }

  // ───────── рішення власника ─────────
  function ruling(root, desk) {
    const decide = async (arg) => { if ((await UI.call('libraryDecide', arg)) !== undefined) UI.redraw(); };
    root.innerHTML = `${desk.items.length ? `<div class="list">${desk.items.map((x) => `<div class="entry" data-id="${esc(x.id)}"><div class="t"><b>${esc(x.title)}</b><small>${line(x.author, day(x.at))}${[x.reason, ...x.reports.map((r) => `Скарга: ${r}`)].filter(Boolean).map((r) => `<br>${esc(r)}`).join('')}</small></div>
      <button class="btn sm" data-text>Текст</button><button class="btn sm pri" data-do="keep">Лишити</button><button class="btn sm" data-do="remove">Прибрати</button><button class="btn sm bad" data-do="block">Заблокувати</button></div>`).join('')}</div>` : UI.empty('Рішень не чекає нічого', 'Тут з’являться сумнівні зразки та скарги.')}
      ${desk.blocked.length ? `<div class="group"><h2>Заблоковані</h2></div><div class="list">${desk.blocked.map((x) => `<div class="entry"><div class="t"><b>${esc(x.author)}</b></div><button class="btn sm" data-free="${esc(x.who)}">Розблокувати</button></div>`).join('')}</div>` : ''}`;
    for (const row of $$('[data-id]', root)) {
      const { id } = row.dataset;
      for (const b of $$('[data-do]', row)) {
        b.onclick = () => UI.busy(b, async () => {
          if (b.dataset.do === 'block' && !(await UI.confirm('Заблокувати автора?', 'Усі його зразки зникнуть, нових він не надішле.', 'Заблокувати', true))) return;
          await decide({ id, action: b.dataset.do });
        });
      }
      $('[data-text]', row).onclick = async () => {
        const text = await UI.call('sampleText', { id });
        if (text !== undefined) UI.modal({ title: 'Текст зразка', wide: true, ok: 'Закрити', cancel: '', html: `<p class="raw">${esc(text)}</p>` });
      };
    }
    for (const b of $$('[data-free]', root)) b.onclick = () => UI.busy(b, () => decide({ action: 'unblock', who: b.dataset.free }));
  }

  // ───────── один зразок ─────────
  Pages.sample = async (root, { id }) => {
    const x = await UI.call('sample', { id });
    if (!root.isConnected) return;
    if (!x) { UI.go('library'); return; }
    root.innerHTML = `<div class="doc"><section class="card pane desk"><div class="scroll" data-desk></div></section><section class="card pane"><div class="top"><button class="btn sm ghost" data-back title="До бібліотеки" aria-label="До бібліотеки">${UI.icon('back')}</button><h2>${esc(x.title)}</h2></div>
      <div class="scroll">${x.note ? `<p style="margin-bottom:16px;overflow-wrap:anywhere">${esc(x.note)}</p>` : ''}<dl class="kv"><dt>Вид</dt><dd>${esc(x.typeName)}</dd><dt>Форма</dt><dd>${esc(x.form)}</dd>${x.author ? `<dt>Автор</dt><dd>${esc(x.author)}</dd>` : ''}<dt>Додано</dt><dd>${esc(day(x.at))}</dd></dl>
      <div class="acts">${x.mine ? `<button class="btn pri" data-a="use">${UI.icon('plus')}Створити за зразком</button>` : `<p class="small muted">Ваша посада такий документ не видає. Його видають: ${esc(x.who.slice(0, 6).join(', '))}${x.who.length > 6 ? ' та інші' : ''}.</p>`}<button class="btn" data-a="fav">${UI.icon('star')}${x.fav ? 'Прибрати з обраного' : 'В обране'}</button><button class="btn" data-a="useful"></button><button class="btn ghost" data-a="report">${UI.icon('flag')}Поскаржитися</button></div></div></section></div>`;
    sheet($('[data-desk]', root), () => x.doc)();
    const useful = $('[data-a=useful]', root);
    const showUseful = () => {
      useful.innerHTML = `${UI.icon('like')}Корисно${x.useful ? ` · ${x.useful}` : ''}`;
      useful.classList.toggle('on', Boolean(x.voted));
      useful.setAttribute('aria-pressed', String(Boolean(x.voted)));
      useful.title = x.voted ? 'Ви позначили зразок корисним. Натисніть ще раз, щоб скасувати.' : 'Позначте, якщо зразок допоміг: такі зразки вище в списку.';
    };
    showUseful();
    const acts = {
      use: () => { UI.ask('sampleTaken', { id }); return UI.go('edit', { type: x.type, input: x.input, options: x.options }); },
      fav: async () => {
        const on = await UI.call('toggleFav', { id });
        if (on === undefined) return;
        UI.toast(on ? 'Додано в обране.' : 'Прибрано з обраного.');
        if (on) UI.redraw(); else UI.go('library');
      },
      useful: async () => {
        if (!(await signedIn())) return;
        const r = await UI.call('voteSample', { id, on: !x.voted });
        if (r === undefined) return;
        Object.assign(x, { voted: r.on, useful: r.useful });
        showUseful();
      },
      report: async () => {
        if (!(await signedIn())) return;
        const sent = await UI.modal({ title: 'Що не так зі зразком?', ok: 'Надіслати', html: '<label class="f"><textarea rows="3" maxlength="300" aria-label="Причина"></textarea></label>', onOk: async (b) => (await UI.call('reportSample', { id, reason: $('textarea', b).value })) !== undefined });
        if (sent) UI.toast('Дякуємо, скаргу надіслано.');
      },
    };
    for (const b of $$('[data-a]', root)) b.onclick = () => UI.busy(b, acts[b.dataset.a]);
    $('[data-back]', root).onclick = () => UI.go('library');
  };

  // ───────── поділитися ─────────
  Pages.share = async (root, { id }) => {
    const s = await UI.call('shareStart', { id });
    if (!root.isConnected) return;
    if (!s) { UI.go('library'); return; }
    const payload = { input: s.input, layout: s.layout, override: s.override };
    const o = payload.override;
    const extra = payload.layout?.extra ?? [];
    root.innerHTML = `<div class="work"><section class="card pane"><div class="top"><button class="btn sm ghost" data-back title="Назад" aria-label="Назад">${UI.icon('back')}</button><h2>Поділитися зразком</h2></div>
      <div class="scroll"><p class="small muted" style="margin-bottom:16px">Вибрані люди, паспорти, підпис і печатка не надсилаються. Перегляньте текст: якщо десь лишилося ім’я, замініть його на «……».</p>
        <label class="f"><span class="l">Назва зразка <span class="req">*</span></span><input name="title" maxlength="80" value="${esc(s.title)}"></label>
        <label class="f"><span class="l">Коли він стане в пригоді</span><textarea name="note" rows="2" maxlength="300"></textarea></label>
        <label class="check" style="margin-bottom:16px"><input type="checkbox" name="shown" checked><span>Показувати моє ім’я з Discord</span></label>
        ${o ? `<label class="f"><span class="l">Шапка: назва документа</span><input data-o="head1" maxlength="80" value="${esc(o.head1)}"></label><label class="f"><span class="l">Шапка: другий рядок</span><input data-o="head2" maxlength="120" value="${esc(o.head2)}"></label><label class="f"><span class="l">Назва</span><input data-o="title" value="${esc(o.title)}"></label><label class="f"><span class="l">Текст</span><textarea data-o="body" rows="14">${esc(o.body)}</textarea></label><div class="group"><h2>Поля форми</h2></div>` : ''}<div data-fields></div>
        ${extra.length ? `<div class="group"><h2>Написи на аркуші</h2></div>${extra.map((x, i) => `<label class="f"><textarea data-x="${i}" rows="2" aria-label="Напис">${esc(x.text)}</textarea></label>`).join('')}` : ''}</div>
      <div class="bot"><div class="note">Текст перевіряє Claude, зазвичай за кілька секунд.</div><button class="btn pri" data-send>${UI.icon('share')}Поділитися</button></div></section>
      <section class="card pane desk"><div class="scroll" data-desk></div></section></div>`;
    let doc = null;
    let seq = 0;
    let timer = 0;
    const paint = sheet($('[data-desk]', root), () => doc);
    const draw = async () => {
      const n = (seq += 1);
      const r = await UI.ask('samplePreview', { type: s.type, payload });
      if (n !== seq || !r.ok) return;
      doc = r.value;
      paint();
    };
    const changed = () => { clearTimeout(timer); timer = setTimeout(draw, 140); };
    UI.form($('[data-fields]', root), s.fields, payload.input, changed);
    for (const el of $$('[data-o]', root)) el.oninput = () => { o[el.dataset.o] = el.value; changed(); };
    for (const el of $$('[data-x]', root)) el.oninput = () => { extra[el.dataset.x].text = el.value; changed(); };
    $('[data-back]', root).onclick = () => UI.go('doc', { id });
    const send = $('[data-send]', root);
    const note = $('.note', root);
    const submit = async () => {
      if (!UI.state.signedIn) {
        if (!(await UI.confirm('Увійдіть через Discord', 'Бібліотека дізнається лише ваше ім’я. Прав на серверах вона не отримує.', 'Увійти')) || !(await signIn())) return;
      }
      note.className = 'note';
      note.textContent = 'Перевіряю…';
      const r = await UI.ask('share', { type: s.type, title: $('[name=title]', root).value, note: $('[name=note]', root).value, anonymous: !$('[name=shown]', root).checked, payload });
      const bad = !r.ok ? r.error : r.value.status === 'rejected' ? r.value.reason || 'Зразок не підійшов.' : '';
      if (bad) {
        note.className = 'note warn';
        note.textContent = bad;
        // Вхід міг застаріти
        await UI.refresh();
        return;
      }
      UI.toast({ published: 'Готово: зразок уже в бібліотеці.', hold: 'Надіслано. Зразок перегляне власник бібліотеки.' }[r.value.status] ?? 'Надіслано. Зразок з’явиться після перевірки.');
      if (!root.isConnected) return;
      view.tab = 'mine';
      UI.go('library');
    };
    send.onclick = () => UI.busy(send, async () => { await submit(); await UI.refresh(); });
    draw();
  };
})();
