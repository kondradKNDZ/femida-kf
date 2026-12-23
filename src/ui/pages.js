/* Сторінки: вітання, каталог, журнал, документ, справи, люди, підпис і печатки, налаштування */
(() => {
  const { esc, $, $$ } = UI;
  const Pages = (UI.pages = {});
  UI.arms = (side) => (side === 'ogp' ? 'img/ogp-arms.png' : 'img/arms.png');
  const dt = Paper.dt;
  const head = (title, text = '', right = '') => `<div class="head"><div class="grow"><h1>${esc(title)}</h1>${text ? `<p>${esc(text)}</p>` : ''}</div>${right}</div>`;
  const empty = (title, text, btn = '') => `<div class="empty"><h2>${esc(title)}</h2>${esc(text)}${btn ? `<br>${btn}` : ''}</div>`;
  const hasText = (q, ...xs) => xs.join(' ').toLowerCase().includes(q.trim().toLowerCase());
  Object.assign(UI, { head, empty, hasText });

  // ───────── вітання й вибір органу ─────────
  /** Перший запуск або зміна органу: у кожного свій профіль, журнал і нумерація. */
  UI.welcome = (root) => {
    const { settings, meta, ready, health } = UI.state;
    document.body.dataset.side = '';
    root.innerHTML = `<div class="hello"><div><h1>${ready ? 'Від якого органу працюєте?' : 'Феміда NG'}</h1><p>${ready ? 'У кожного органу свій профіль, журнал і нумерація.' : 'Усі документи державної влади штату NG. Без входу й паролів: усе зберігається на цьому комп’ютері.'}</p>
      ${!ready && health === 'broken' ? '<div class="numwarn" data-broken style="max-width:640px;margin:0 auto 24px"><b>Файл даних пошкоджено.</b> Його відкладено, нічого не стерто. Поверніть дані з автоматичної копії або зі свого файлу.</div>' : ''}
      <div class="sides">${Object.entries(meta.sides).map(([k, s]) => `<button class="card pickside" data-s="${k}"><img src="${UI.arms(k)}" alt=""><b>${esc(s.name)}</b><small>${esc(settings.profiles[k].name ? `${settings.profiles[k].name}, ${UI.posTitle(settings.profiles[k])}` : s.about)}</small></button>`).join('')}</div>
      ${ready ? `<button class="btn ghost" data-back style="margin-top:22px">${UI.icon('back')}Назад</button>` : '<div class="row" style="justify-content:center;margin-top:24px"><button class="btn ghost" data-file>Відновити з файлу</button><button class="btn ghost hidden" data-auto>Автоматичні копії</button></div>'}<div class="by">By Richi · неофіційна збірка</div></div></div>`;
    for (const b of $$('[data-s]', root)) {
      b.onclick = async () => {
        const side = b.dataset.s;
        if (!settings.profiles[side].name) { UI.profile(root, side); return; }
        if ((await UI.call('setSide', { side })) !== undefined) UI.go('create');
      };
    }
    if (ready) { $('[data-back]', root).onclick = () => UI.go('create'); return; }
    $('[data-file]', root).onclick = (e) => UI.busy(e.currentTarget, UI.restoreFile);
    const auto = $('[data-auto]', root);
    auto.onclick = () => UI.busy(auto, UI.snapshotsModal);
    // Кнопка — лише коли є з чого відновлювати
    UI.ask('snapshots').then((r) => { if (r.ok && r.value.length) auto.classList.remove('hidden'); });
  };

  const profileFields = (side, p = UI.state.settings.profiles[side]) => {
    const { positions, sides, ministries } = UI.state.meta;
    return `<label class="f"><span class="l">Ім’я та прізвище <span class="req">*</span></span><input name="name" maxlength="60" value="${esc(p.name)}"></label>
      <label class="f"><span class="l">Номер паспорта</span><input name="passport" maxlength="10" inputmode="numeric" value="${esc(p.passport)}"></label>
      <label class="f"><span class="l">Посада</span><select name="position">${UI.opts(sides[side].positions.map((k) => [k, positions.find((x) => x.k === k).title]), p.position)}</select></label>
      <label class="f" data-m><span class="l">Міністерство <span class="req">*</span></span><select name="ministry">${UI.opts(ministries.map((m) => [m.k, m.name]), p.ministry, '— оберіть —')}</select></label>`;
  };
  // Міністерство питаємо лише в заступника міністра
  const wireProfile = (form) => {
    const pos = $('[name=position]', form);
    const sync = () => $('[data-m]', form).classList.toggle('hidden', pos.value !== 'dep_min');
    pos.onchange = sync;
    sync();
  };

  UI.profile = (root, side) => {
    document.body.dataset.side = side;
    root.innerHTML = `<div class="hello"><form class="card start"><div class="row" style="margin-bottom:20px"><img src="${UI.arms(side)}" alt=""><h2 class="grow">${esc(UI.state.meta.sides[side].full)}</h2></div>
      ${profileFields(side)}<p class="small muted" style="margin:-4px 0 18px">Так вас буде підписано в документах. Підпис і печатку можна додати потім.</p>
      <div class="row"><button type="button" class="btn ghost" data-back>${UI.icon('back')}Назад</button><span class="grow"></span><button class="btn pri">Почати роботу</button></div></form></div>`;
    $('[data-back]', root).onclick = () => UI.welcome(root);
    wireProfile($('form', root));
    $('form', root).onsubmit = (e) => {
      e.preventDefault();
      UI.busy($('.pri', root), async () => {
        if ((await UI.call('saveProfile', { side, ...UI.read(root) })) === undefined) return;
        await UI.refresh();
        UI.go('create');
      });
    };
    $('[name=name]', root).focus();
  };

  // ───────── каталог ─────────
  Pages.create = (root) => {
    const s = UI.state;
    const groups = [...new Set(s.catalogue.map((t) => t.groupName))];
    root.innerHTML = `${head('Новий документ', 'Оберіть вид: бланк з’явиться одразу й оновлюватиметься, поки ви заповнюєте форму.')}
      ${todayBlock(s.today)}
      ${s.drafts.length ? `<div class="group"><h2>Чернетки</h2></div><div class="list">${s.drafts.map((d) => `<div class="entry"><div class="t"><b>${esc(d.title)}</b><small>${esc(draftHint(d))}змінено ${esc(dt(d.updatedAt))}</small></div><button class="btn sm" data-draft="${esc(d.id)}">Продовжити</button><button class="btn sm ghost" data-drop="${esc(d.id)}" title="Видалити чернетку" aria-label="Видалити чернетку">${UI.icon('bin')}</button></div>`).join('')}</div>` : ''}
      <div class="tools"><input type="search" data-find placeholder="Знайти вид документа: догана, вирок, указ, НАК…" aria-label="Знайти вид документа"></div>
      <div data-tiles></div>`;
    // Часті: види, які ви підписували щонайменше двічі, найуживаніші спершу
    const used = new Map();
    for (const d of s.docs) used.set(d.type, (used.get(d.type) ?? 0) + 1);
    const often = s.catalogue.filter((t) => (used.get(t.key) ?? 0) >= 2).sort((a, b) => used.get(b.key) - used.get(a.key)).slice(0, 6);
    const tile = (t) => `<button class="card tile" data-type="${esc(t.key)}"><span class="chip">${esc(t.index)}</span><b>${esc(t.title)}</b><small>${esc(t.law)}</small></button>`;
    const block = (name, list) => (list.length ? `<div class="group"><h2>${esc(name)}</h2></div><div class="tiles">${list.map(tile).join('')}</div>` : '');
    const box = $('[data-tiles]', root);
    const find = $('[data-find]', root);
    const draw = () => {
      const q = find.value.trim();
      box.innerHTML = q
        ? block('Знайдено', s.catalogue.filter((t) => q.toLowerCase().split(/\s+/).every((w) => hasText(w, t.title, t.index, t.law, t.groupName)))) || empty('Нічого не знайдено', 'Спробуйте інше слово або очистьте пошук.')
        : block('Часто', often) + groups.map((g) => block(g, s.catalogue.filter((t) => t.groupName === g))).join('');
      for (const b of $$('[data-type]', box)) b.onclick = () => UI.go('edit', { type: b.dataset.type });
    };
    find.oninput = draw;
    // Enter відкриває перший знайдений
    find.onkeydown = (e) => { if (e.key === 'Enter' && find.value.trim()) $('[data-type]', box)?.click(); };
    draw();
    for (const b of $$('[data-draft]', root)) b.onclick = () => { const d = s.drafts.find((x) => x.id === b.dataset.draft); UI.go('edit', { type: d.type, input: d.input, options: d.options, draftId: d.id }); };
    for (const b of $$('[data-drop]', root)) b.onclick = () => drop('drafts', b.dataset.drop, 'Видалити чернетку?', 'Набране в ній зникне.');
    wireToday(root, s.today);
  };
  // «Сьогодні»: строки, що минули або спливають протягом доби. Порожній блок не показується
  const TODAY_MAX = 8;
  const todayBlock = (rows = []) => (rows.length ? `<div class="group"><h2>Сьогодні</h2></div><div class="list today">${rows.slice(0, TODAY_MAX).map((r, i) => `<button class="entry" data-today="${i}"><span class="no">${esc(r.no || '—')}</span><span class="t"><b>${esc(r.title)}</b><small>${esc(r.what)}</small></span><span class="chip ${r.late ? 'bad' : 'warn'}">${r.late ? 'строк минув ' : r.event ? '' : 'до '}${esc(dt(r.at))}</span></button>`).join('')}</div>${rows.length > TODAY_MAX ? `<p class="small muted today-more">І ще ${rows.length - TODAY_MAX}: дивіться журнал і справи.</p>` : ''}` : '');
  const wireToday = (root, rows = []) => {
    for (const b of $$('[data-today]', root)) {
      b.onclick = async () => {
        const r = rows[Number(b.dataset.today)];
        if (r.kind === 'doc') { UI.go('doc', { id: r.id }); return; }
        const c = (r.kind === 'pcase' ? UI.state.pcases : UI.state.cases).find((x) => x.id === r.id);
        if (c && (await (r.kind === 'pcase' ? UI.pcaseModal : UI.caseModal)(c))) { await UI.refresh(); UI.redraw(); }
      };
    }
  };
  const draftHint = (d) => {
    const f = d.input ?? {};
    const t = [f.title, f.subject, f.person?.name, f.defendant?.name, f.target?.name, f.text].find((x) => typeof x === 'string' && x.trim());
    return t ? `${t.trim().slice(0, 70)} · ` : '';
  };

  async function drop(list, id, title, text) {
    if (!(await UI.confirm(title, text, 'Видалити', true))) return;
    const r = await UI.call('removeRow', { list, id });
    if (r === undefined) return;
    await UI.refresh();
    await UI.redraw();
    UI.undoToast(r);
  }

  UI.dropRow = drop;

  // ───────── журнал ─────────
  const dueChip = (d) => {
    if (!d.due || d.done || d.status !== 'published') return '';
    return `<span class="chip ${d.due < Date.now() ? 'bad' : 'warn'}">${d.due < Date.now() ? 'строк минув' : 'до'} ${esc(dt(d.due))}</span>`;
  };
  const PAGE = 100;
  const STATE = {
    valid: { name: 'Чинні', fits: (d) => d.status === 'published' }, annulled: { name: 'Анульовані', fits: (d) => d.status === 'annulled' },
    due: { name: 'На контролі', fits: (d) => d.due && !d.done && d.status === 'published' }, late: { name: 'Строк минув', fits: (d) => d.due && !d.done && d.status === 'published' && d.due < Date.now() },
  };
  Pages.journal = (root) => {
    const { docs } = UI.state;
    if (!docs.length) {
      root.innerHTML = head('Журнал') + empty('Тут будуть підписані документи', 'Їх можна зберегти як PNG або PDF, скопіювати чи анулювати.', '<button class="btn pri" data-new>Створити документ</button>');
      $('[data-new]', root).onclick = () => UI.go('create');
      return;
    }
    const types = [...new Map(docs.map((d) => [d.type, d.typeName])).entries()];
    root.innerHTML = `${head('Журнал', `Підписаних документів: ${docs.length}`)}<div class="tools"><input type="search" placeholder="Номер, назва, текст або ім’я" aria-label="Пошук"><select aria-label="Вид документа">${UI.opts(types, '', 'Усі види')}</select><select data-state aria-label="Стан">${UI.opts(Object.entries(STATE).map(([k, x]) => [k, x.name]), '', 'Будь-який стан')}</select><select data-days aria-label="Час">${UI.opts([['7', 'За тиждень'], ['30', 'За місяць'], ['365', 'За рік']], '', 'За весь час')}</select></div><p class="small muted" data-total style="margin:-4px 0 10px"></p><div class="list"></div><div class="loadmore hidden"><button class="btn" data-more>Показати ще</button></div>`;
    const [q, sel, box, state, days, more] = [$('input', root), $('select', root), $('.list', root), $('[data-state]', root), $('[data-days]', root), $('.loadmore', root)];
    let limit = PAGE;
    let found = null;
    let seq = 0;
    let timer = 0;
    const draw = () => {
      const rows = docs.filter((d) => (!sel.value || d.type === sel.value) && (!found || found.has(d.id)) && (!state.value || STATE[state.value].fits(d)) && (!days.value || Date.now() - d.publishedAt <= Number(days.value) * 864e5));
      const narrow = q.value.trim() || sel.value || state.value || days.value;
      $('[data-total]', root).textContent = narrow ? `Знайдено: ${rows.length}` : '';
      more.classList.toggle('hidden', rows.length <= limit);
      box.innerHTML = rows.slice(0, limit).map((d) => `<button class="entry" data-id="${esc(d.id)}"><span class="no">${esc(d.regNo)}</span><span class="t"><b>${esc(d.title || d.typeName)}</b><small>${esc(dt(d.publishedAt))} · ${esc(d.signerName)}</small></span>${dueChip(d)}${d.status === 'annulled' ? '<span class="chip bad">анульовано</span>' : ''}</button>`).join('')
        || empty('Нічого не знайдено', 'Змініть пошук або вид документа.');
      for (const b of $$('[data-id]', box)) b.onclick = () => UI.go('doc', { id: b.dataset.id });
    };
    // Без пошуку — увесь список одразу; з пошуком текст шукає основний процес, коли людина зупинилася
    const find = (pause) => {
      clearTimeout(timer);
      const n = (seq += 1);
      if (!q.value.trim()) { found = null; draw(); return; }
      timer = setTimeout(async () => {
        const r = await UI.ask('searchDocs', { q: q.value, type: sel.value });
        if (n !== seq || !root.isConnected) return;
        found = new Set(r.ok ? r.value : []);
        draw();
      }, pause);
    };
    q.oninput = () => { limit = PAGE; find(200); };
    sel.onchange = () => { limit = PAGE; find(0); };
    state.onchange = days.onchange = () => { limit = PAGE; draw(); };
    $('[data-more]', root).onclick = () => { limit += PAGE; draw(); };
    draw();
    $('.head', root).insertAdjacentHTML('beforeend', UI.csvButton());
    UI.wireCsv(root, 'journal');
  };

  // ───────── документ ─────────
  Pages.doc = async (root, { id }) => {
    const d = await UI.call('view', { id });
    if (!d) { UI.go('journal'); return; }
    root.innerHTML = `<div class="doc"><section class="card pane desk"><div class="sheetbar hidden"><div class="grow" data-bar></div><button class="btn pri sm" data-ready>Готово</button></div><div class="scroll" data-desk></div></section><section class="card pane"><div class="top"><button class="btn sm ghost" data-back title="До журналу" aria-label="До журналу">${UI.icon('back')}</button><h2>${esc(d.regNo)}</h2>${d.status === 'annulled' ? '<span class="chip bad">анульовано</span>' : '<span class="chip ok">підписано</span>'}</div>
      <div class="scroll"><dl class="kv"><dt>Вид</dt><dd>${esc(d.typeName)}</dd><dt>Підписав</dt><dd>${esc(d.signerName)}</dd><dt>Дата</dt><dd>${esc(dt(d.publishedAt))}</dd>${d.verify ? `<dt>Код</dt><dd class="code">${esc(d.verify)}</dd>` : ''}${d.due && d.status === 'published' ? `<dt>Строк</dt><dd>${d.done ? 'виконано' : `до ${esc(dt(d.due))}`}</dd>` : ''}${d.sent?.length ? `<dt>Опубліковано</dt><dd>${d.sent.map((x) => esc(x.name)).join('<br>')}</dd>` : ''}${d.annul ? `<dt>Анульовано</dt><dd>${esc(d.annul.docNo)}: ${esc(d.annul.reason)}</dd>` : ''}</dl>
      <div class="acts"><button class="btn pri" data-a="publish">${UI.icon('send')}Опублікувати</button><button class="btn" data-a="arrange">${UI.icon('move')}Редагувати аркуш</button><button class="btn" data-a="png">${UI.icon('save')}Зберегти PNG</button><button class="btn" data-a="pdf">${UI.icon('save')}Зберегти PDF</button><span data-copy class="acts"></span>
        <button class="btn" data-a="text">${UI.icon('text')}Копіювати текст</button><button class="btn" data-a="print">${UI.icon('print')}Друк</button><button class="btn" data-a="folder">${UI.icon('folder')}Папка з документами</button>
        ${d.due && d.status === 'published' ? `<button class="btn" data-a="done">${UI.icon('check')}${d.done ? 'Повернути на контроль' : 'Позначити виконаним'}</button>` : ''}
        <button class="btn" data-a="kf">${UI.icon('folder')}Додати до кейс-файлу</button><button class="btn" data-a="no">${UI.icon('pen')}Змінити номер</button>${d.can.copy ? `<button class="btn" data-a="again">${UI.icon('copy')}Створити на основі цього</button>${UI.state.library ? `<button class="btn" data-a="share">${UI.icon('share')}Поділитися зразком</button>` : ''}` : ''}${d.can.annul ? `<button class="btn bad" data-a="annul">${UI.icon('stop')}Анулювати</button>` : ''}<button class="btn ghost" data-a="remove">${UI.icon('bin')}Видалити з журналу</button></div></div></section></div>`;
    const desk = $('[data-desk]', root);
    let arranger = null;
    const paint = () => {
      const top = desk.scrollTop;
      Paper.show(desk, d);
      desk.scrollTop = top;
      arranger?.refresh();
    };
    // Підписаний документ: кожна зміна на аркуші зберігається одразу, є скасування
    const arrange = () => {
      $('.doc', root).classList.add('wide');
      $('.sheetbar', root).classList.remove('hidden');
      arranger = UI.arranger(desk, $('[data-bar]', root), {
        layout: () => d.layout, setLayout: (x) => { d.layout = x; }, stamps: () => d.stamps.map(({ page, x, y, w }) => ({ page, x, y, w })), stamp: (i) => d.stamps[i], setStamp: (i, patch) => Object.assign(d.stamps[i] ?? {}, patch),
        paint, changed: () => UI.call('saveLayout', { id, layout: d.layout, stamps: d.stamps.map(({ page, x, y, w }) => ({ page, x, y, w })) }),
      });
      paint();
    };
    $('[data-ready]', root).onclick = () => UI.redraw();
    paint();
    document.fonts.ready.then(() => { if (desk.isConnected && !arranger?.busy()) paint(); });
    let width = desk.clientWidth;
    new ResizeObserver(() => requestAnimationFrame(() => { if (desk.isConnected && desk.clientWidth !== width && !arranger?.busy()) { width = desk.clientWidth; paint(); } })).observe(desk);

    const count = $$('article.sheet', desk).length;
    const copy = $('[data-copy]', root);
    copy.innerHTML = Array.from({ length: count }, (_, i) => `<button class="btn" data-page="${i}">${UI.icon('copy')}Копіювати ${count > 1 ? `аркуш ${i + 1}` : 'зображення'}</button>`).join('');
    for (const b of $$('[data-page]', copy)) b.onclick = () => UI.busy(b, async () => { if ((await UI.call('copyPage', { id, page: Number(b.dataset.page) })) !== undefined) UI.toast('Скопійовано: вставте в Discord через Ctrl+V.'); });

    const save = async (name) => { const r = await UI.call(name, { id }); if (r) UI.toast(r.count > 1 ? `Збережено аркушів: ${r.count}.` : 'Збережено.', { file: r.file }); };
    const acts = {
      publish: () => UI.publish(d, count), arrange,
      no: async () => {
        const yes = await UI.modal({
          title: `Змінити номер ${d.regNo}`, html: `<label class="f"><span class="l">Реєстраційний номер</span><input name="regNo" maxlength="40" value="${esc(d.regNo)}"><span class="h">Уже збережені файли й надіслані повідомлення не зміняться.</span></label>`,
          onOk: async (b) => {
            const send = (force) => UI.ask('renumber', { id, regNo: $('input', b).value, force });
            let r = await send(false);
            if (!r.ok && r.law) { if (!(await UI.confirm('Номер зайнятий', r.error, 'Усе одно змінити'))) return false; r = await send(true); }
            if (!r.ok) UI.toast(r.error, { bad: true });
            return r.ok;
          },
        });
        if (yes) UI.redraw();
      },
      png: () => save('savePng'), pdf: () => save('savePdf'), print: () => UI.call('print', { id }), folder: () => UI.call('reveal', {}),
      text: async () => { if ((await UI.call('copyText', { text: Paper.plain(d) })) !== undefined) UI.toast('Текст скопійовано.'); },
      done: async () => { await UI.call('setDone', { id, done: !d.done }); await UI.refresh(); UI.redraw(); },
      again: () => UI.go('edit', { type: d.type, input: d.fields, options: { layout: d.layout ?? null } }),
      share: () => UI.go('share', { id }), kf: () => UI.toCase(id),
      annul: async () => {
        let act = null;
        await UI.modal({
          title: `Анулювати ${d.regNo}?`, ok: 'Анулювати', bad: true, html: '<p>Буде створено окремий акт про анулювання (ст. 60.1 Закону про державні документи).</p><label class="f"><span class="l">Підстава</span><textarea rows="3"></textarea></label>',
          onOk: async (b) => { act = await UI.call('annul', { id, reason: $('textarea', b).value }); return Boolean(act); },
        });
        if (!act) return;
        await UI.refresh();
        UI.go('doc', { id: act.id });
      },
      remove: async () => {
        if (!(await UI.confirm(`Видалити ${d.regNo}?`, 'Документ зникне з журналу. Протягом 30 днів його можна повернути з кошика в налаштуваннях. Збережені файли PNG і PDF лишаться.', 'Видалити', true))) return;
        const r = await UI.call('removeDoc', { id });
        if (r === undefined) return;
        await UI.refresh();
        await UI.go('journal');
        UI.undoToast(r);
      },
    };
    for (const b of $$('[data-a]', root)) b.onclick = () => UI.busy(b, acts[b.dataset.a]);
    $('[data-back]', root).onclick = () => UI.go('journal');
  };

  // ───────── справи ─────────
  const docLinks = (c) => (c.docs ?? []).map((id) => UI.state.docs.find((d) => d.id === id)).filter(Boolean).map((d) => `<button class="btn sm ghost" data-doc="${esc(d.id)}">${esc(d.regNo)}</button>`).join('');
  Pages.cases = (root) => {
    const ogp = UI.state.settings.side === 'ogp';
    const rows = (ogp ? UI.state.pcases : UI.state.cases).slice().sort((a, b) => b.createdAt - a.createdAt);
    const add = `<button class="btn pri" data-new>${UI.icon('plus')}Нова справа</button>`;
    const modal = ogp ? UI.pcaseModal : UI.caseModal;
    root.innerHTML = `${head(ogp ? 'Справи прокуратури' : 'Судові справи', ogp ? 'Матеріали від силових структур. На рішення — 48 годин від прийняття.' : 'Ухвали, вироки й рішення беруть зі справи номер, сторони та засідання.', rows.length ? `${UI.csvButton()}${add}` : '')}
      ${rows.length ? '<div class="tools"><input type="search" placeholder="Номер, назва або сторона" aria-label="Пошук"></div><div class="list"></div><div class="loadmore hidden"><button class="btn" data-more>Показати ще</button></div>' : empty('Справ ще немає', ogp ? 'Додайте справу, щоб стежити за строком і прив’язувати до неї документи.' : 'Додайте справу — і її можна буде обрати в ухвалі, вироку чи рішенні.', add)}`;
    $('[data-new]', root).onclick = async () => { if (await modal()) { await UI.refresh(); UI.redraw(); } };
    UI.wireCsv(root, 'cases');
    const box = $('.list', root);
    if (!box) return;
    const q = $('input', root);
    const { status, pstatus, pterm, kinds } = UI.state.meta;
    const courtRow = (c) => `<span class="t"><b>${esc(c.title)}</b><small>${esc(kinds[c.kind] ?? '')}${c.hearing?.at ? ` · засідання ${esc(dt(c.hearing.at))}` : ''}${c.judgeName ? ` · суддя ${esc(c.judgeName)}` : ''}</small></span>${docLinks(c)}<span class="chip ${['refused', 'returned', 'denied'].includes(c.status) ? 'bad' : ['decided', 'in_force', 'granted'].includes(c.status) ? 'ok' : 'dim'}">${esc(status[c.status] ?? '')}</span>`;
    const prosRow = (c) => {
      const open = ['review', 'opened'].includes(c.status);
      const late = open && Date.now() > c.receivedAt + pterm;
      return `<span class="t"><b>${esc(c.title)}</b><small>${esc(c.from)} · прийнято ${esc(dt(c.receivedAt))}</small></span>${docLinks(c)}${open ? `<span class="chip ${late ? 'bad' : 'warn'}">${late ? 'строк минув' : 'до'} ${esc(dt(c.receivedAt + pterm))}</span>` : ''}<span class="chip ${c.status === 'court' ? 'ok' : 'dim'}">${esc(pstatus[c.status] ?? '')}</span><button class="btn sm" data-post="${esc(c.id)}">Документ</button>`;
    };
    let limit = PAGE;
    const draw = () => {
      const list = rows.filter((c) => hasText(q.value, c.no, c.title, c.defendant?.name, c.plaintiff?.name, c.from));
      $('.loadmore', root).classList.toggle('hidden', list.length <= limit);
      box.innerHTML = list.slice(0, limit).map((c) => `<div class="entry"><span class="no">${esc(c.no || (ogp ? '—' : 'без номера'))}</span>${ogp ? prosRow(c) : courtRow(c)}
        <button class="btn sm" data-kf="${esc(c.id)}" title="Усі документи справи одним PDF">Кейс-файл</button><button class="btn sm" data-edit="${esc(c.id)}">Відкрити</button><button class="btn sm ghost" data-drop="${esc(c.id)}" title="Видалити справу" aria-label="Видалити справу">${UI.icon('bin')}</button></div>`).join('') || empty('Нічого не знайдено', 'Змініть пошук.');
      for (const b of $$('[data-edit]', box)) b.onclick = async () => { if (await modal(rows.find((c) => c.id === b.dataset.edit))) { await UI.refresh(); UI.redraw(); } };
      for (const b of $$('[data-drop]', box)) b.onclick = () => drop(ogp ? 'pcases' : 'cases', b.dataset.drop, 'Видалити справу?', 'Підписані документи лишаться в журналі.');
      for (const b of $$('[data-doc]', box)) b.onclick = () => UI.go('doc', { id: b.dataset.doc });
      for (const b of $$('[data-kf]', box)) b.onclick = () => UI.busy(b, () => UI.openCase({ from: { list: ogp ? 'pcases' : 'cases', id: b.dataset.kf } }));
      for (const b of $$('[data-post]', box)) b.onclick = () => pickDoc(b.dataset.post);
    };
    q.oninput = () => { limit = PAGE; draw(); };
    $('[data-more]', root).onclick = () => { limit += PAGE; draw(); };
    draw();
  };

  async function pickDoc(pcase) {
    const types = UI.state.catalogue.filter((t) => ['prosecution', 'free'].includes(t.group));
    if (!types.length) { UI.toast('Ваша посада не видає документів прокурора.', { bad: true }); return; }
    let type = null;
    await UI.modal({ title: 'Документ у справі', ok: 'Далі', html: `<label class="f"><span class="l">Вид документа</span><select>${UI.opts(types.map((t) => [t.key, t.title]), 'post')}</select></label>`, onOk: (b) => { type = $('select', b).value; } });
    if (type) UI.go('edit', { type, pcase });
  }

  // ───────── люди ─────────
  Pages.people = (root) => {
    const people = UI.state.people.slice().sort((a, b) => a.name.localeCompare(b.name, 'uk'));
    const add = `<button class="btn pri" data-new>${UI.icon('plus')}Додати людину</button>`;
    root.innerHTML = `${head('Люди', 'Колеги й учасники справ. Ім’я, посада та паспорт підставляються в документи.', people.length ? add : '')}
      ${people.length ? '<div class="tools"><input type="search" placeholder="Ім’я, паспорт або посада" aria-label="Пошук"></div><div class="list"></div>' : empty('Довідник порожній', 'Додайте людей, яких часто згадуєте в документах.', add)}`;
    $('[data-new]', root).onclick = async () => { if (await UI.personModal()) { await UI.refresh(); UI.redraw(); } };
    const box = $('.list', root);
    if (!box) return;
    const q = $('input', root);
    const draw = () => {
      box.innerHTML = people.filter((p) => hasText(q.value, p.name, p.passport, UI.posTitle(p))).map((p) => `<div class="entry"><span class="no">${p.passport ? `# ${esc(p.passport)}` : '<span class="muted">без паспорта</span>'}</span><span class="t"><b>${esc(p.name)}</b><small>${esc(UI.posTitle(p))}</small></span><button class="btn sm" data-edit="${esc(p.id)}">Змінити</button><button class="btn sm ghost" data-drop="${esc(p.id)}" title="Видалити" aria-label="Видалити">${UI.icon('bin')}</button></div>`).join('') || empty('Нічого не знайдено', 'Змініть пошук.');
      for (const b of $$('[data-edit]', box)) b.onclick = async () => { if (await UI.personModal(people.find((p) => p.id === b.dataset.edit))) { await UI.refresh(); UI.redraw(); } };
      for (const b of $$('[data-drop]', box)) b.onclick = () => drop('people', b.dataset.drop, 'Видалити людину?', 'Підписані документи не зміняться.');
    };
    q.oninput = draw;
    draw();
    twins(root, people);
  };

  // Схожі записи в довіднику: однаковий паспорт або схоже ім’я. Об’єднання переносить посилання з документів і справ
  async function twins(root, people) {
    const list = await UI.call('peopleTwins');
    if (!list?.length) return;
    const byId = new Map(people.map((p) => [p.id, p]));
    const line = (p) => `${esc(p.name)}${p.passport ? ` (# ${esc(p.passport)})` : ''}`;
    const rows = list.map((x) => [byId.get(x.a), byId.get(x.b), x.why]).filter(([a, b]) => a && b);
    if (!rows.length) return;
    const el = document.createElement('div');
    el.innerHTML = `<div class="group"><h2>Можливо, одна людина</h2></div><p class="small muted" style="margin:-4px 0 12px">Схожі імена або однаковий паспорт. Якщо це та сама людина, об’єднайте записи: документи й справи перейдуть на той, що лишається.</p>
      <div class="list">${rows.map(([a, b, why], i) => `<div class="entry"><span class="t"><b>${line(a)} і ${line(b)}</b><small>${why === 'passport' ? 'однаковий паспорт' : 'схожі імена'}</small></span><button class="btn sm" data-merge="${i}">Об’єднати</button></div>`).join('')}</div>`;
    root.append(el);
    for (const b of $$('[data-merge]', el)) {
      b.onclick = async () => {
        const [a, c] = rows[Number(b.dataset.merge)];
        let keep = a.id;
        const ok = await UI.modal({
          title: 'Об’єднати записи', ok: 'Об’єднати',
          html: `<p>Який запис лишити? Другий зникне з довідника, а документи, чернетки й справи посилатимуться на перший. Порожній паспорт чи посада доповняться з другого.</p>
            ${[a, c].map((p, i) => `<label class="check"><input type="radio" name="keep" value="${esc(p.id)}"${i === 0 ? ' checked' : ''}><span>${line(p)} — ${esc(UI.posTitle(p))}</span></label>`).join('')}`,
          onOk: (body) => { keep = $('input[name=keep]:checked', body)?.value ?? a.id; },
        });
        if (!ok) return;
        const drop = keep === a.id ? c.id : a.id;
        if ((await UI.call('mergePeople', { keep, drop })) === undefined) return;
        await UI.refresh();
        UI.redraw();
        UI.toast('Записи об’єднано.');
      };
    }
  }

  // ───────── підпис і печатки ─────────
  Pages.sign = (root) => {
    const { settings, stamps } = UI.state;
    const { side } = settings;
    const p = settings.profiles[side];
    const seal = p.sealImage ? `<img src="${esc(p.sealImage)}" alt="Печатка">` : side === 'ogp' ? '<img src="img/ogp-seal.png" alt="Печатка">' : Paper.seal('seal', p.stdSeal);
    root.innerHTML = `${head('Підпис і печатки', 'Нове зображення діє для наступних документів. Уже підписані не змінюються.')}
      <div class="two"><section class="card"><h2>Мій підпис</h2><p>Фото на білому папері підходить: тло прибереться саме.</p><div class="shot">${p.signatureImage ? `<img src="${esc(p.signatureImage)}" alt="Підпис">` : `<span class="hand">${esc(p.name)}</span>`}</div>
        <div class="row"><button class="btn" data-a="sigfile">Завантажити</button><button class="btn" data-a="sigdraw">Намалювати</button>${p.signatureImage ? '<button class="btn ghost" data-a="sigoff">Прибрати</button>' : ''}</div></section>
      <section class="card"><h2>Печатка</h2><p>Стандартна печатка вже стоїть. Можна замінити її своєю.</p><div class="shot">${seal}</div>
        <div class="row"><button class="btn" data-a="seal">Завантажити свою</button>${p.sealImage ? '<button class="btn ghost" data-a="sealoff">Повернути стандартну</button>' : ''}</div></section></div>
      <div class="group"><h2>Додаткові печатки та штампи</h2></div>
      ${stamps.length ? `<div class="stamps">${stamps.map((s) => `<figure><div class="shot"><img src="${esc(s.image)}" alt=""></div><div class="small">${esc(s.name)}</div><button class="btn sm ghost" data-drop="${esc(s.id)}">Видалити</button></figure>`).join('')}</div><br>` : ''}
      <button class="btn" data-a="stamp">${UI.icon('plus')}Додати печатку або штамп</button>
      <p class="small muted" style="margin-top:10px">У редакторі документа штамп можна поставити в будь-яке місце бланка.</p>`;

    const set = async (kind, image) => {
      if ((await UI.call('saveProfileImage', { side, kind, image })) === undefined) return;
      await UI.refresh();
      UI.redraw();
    };
    const signature = async (src) => {
      if (!src) return;
      try { await set('signature', await Paper.sigProcess(src)); } catch (e) { UI.toast(e.message, { bad: true }); }
    };
    // Печатка: вибір файлу, назва (для додаткових) і чи прибирати біле тло — з одразу видимим результатом
    const stampDialog = async (title, named) => {
      const src = await UI.pickImage();
      if (!src) return null;
      let out = null;
      const yes = await UI.modal({
        title, html: `<div class="shot"></div>${named ? '<label class="f"><span class="l">Назва</span><input maxlength="60" placeholder="Напр.: Копія вірна"></label>' : ''}<label class="check"><input type="checkbox" checked><span>Прибрати біле тло</span></label>`,
        onOpen: (b) => {
          const draw = async () => {
            try { out = await UI.stampImage(src, $('[type=checkbox]', b).checked); $('.shot', b).innerHTML = `<img src="${out}" alt="">`; } catch (e) { out = null; $('.shot', b).textContent = e.message; }
          };
          $('[type=checkbox]', b).onchange = draw;
          draw();
        },
        onOk: (b) => { if (out) out = { image: out, name: $('input:not([type=checkbox])', b)?.value }; return Boolean(out); },
      });
      return yes ? out : null;
    };
    const acts = {
      sigfile: async () => signature(await UI.pickImage()), sigdraw: async () => signature(await UI.drawSignature()), sigoff: () => set('signature', null),
      seal: async () => { const r = await stampDialog('Моя печатка', false); if (r) await set('seal', r.image); }, sealoff: () => set('seal', null),
      stamp: async () => {
        const r = await stampDialog('Нова печатка або штамп', true);
        if (!r || !(await UI.call('saveStamp', r))) return;
        await UI.refresh();
        UI.redraw();
      },
    };
    for (const b of $$('[data-a]', root)) b.onclick = () => acts[b.dataset.a]();
    for (const b of $$('[data-drop]', root)) b.onclick = () => drop('stamps', b.dataset.drop, 'Видалити штамп?', 'На вже підписаних документах він лишиться.');
  };

  // ───────── налаштування ─────────
  // Перевірка журналу: лише коли є що сказати
  const numWarn = (rows = []) => (rows.length ? `<div class="numwarn" data-numwarn><b>Перевірте нумерацію в журналі</b><ul>${rows.map((r) => `<li>${esc(r.text)}</li>`).join('')}</ul></div>` : '');
  Pages.settings = (root) => {
    const { settings, version, rules = {} } = UI.state;
    root.innerHTML = `${head('Налаштування')}<div class="two">
      <div><form class="card" data-me style="margin-bottom:16px"><h2>Мій профіль</h2><p>${esc(UI.state.meta.sides[settings.side].full)}</p>${profileFields(settings.side)}<button class="btn pri">Зберегти</button></form>
      <section class="card" data-cast><h2>Персонажі</h2><p>Якщо граєте кількома персонажами в цьому органі. Журнал і нумерація спільні, підпис і печатка в кожного свої.</p>
        ${(settings.cast?.[settings.side] ?? []).length ? `<div class="list" style="margin-bottom:12px">${settings.cast[settings.side].map((c) => `<div class="entry"><span class="t"><b>${esc(c.name)}</b><small>${esc(UI.posTitle(c))}</small></span><button class="btn sm" data-cast-go="${esc(c.id)}">Перейти</button><button class="btn sm ghost" data-cast-drop="${esc(c.id)}" title="Видалити персонажа" aria-label="Видалити персонажа">${UI.icon('bin')}</button></div>`).join('')}</div>` : ''}
        <button class="btn" data-a="cast">${UI.icon('plus')}Додати персонажа</button></section></div>
      <div><form class="card" data-set style="margin-bottom:16px"><h2>Бланк</h2><p>Де оприлюднюються документи. Ця фраза стоїть унизу бланка й у тексті судових рішень.</p>
        <label class="f"><span class="l">Підписано / оприлюднено</span><input name="phrase" maxlength="120" value="${esc(settings.phrase)}" placeholder="на Державному порталі штату NG"></label>
        <label class="check" style="margin-bottom:12px"><input type="checkbox"${settings.verify ? ' checked' : ''}><span>Друкувати код перевірки. За ним документ можна знайти у вашому журналі.</span></label><button class="btn pri">Зберегти</button></form>
      <section class="card" style="margin-bottom:16px"><h2>Папка для PNG і PDF</h2><p style="overflow-wrap:anywhere">${esc(settings.exportDir)}</p><div class="row"><button class="btn" data-a="dir">Змінити</button><button class="btn ghost" data-a="open">Відкрити</button></div></section>
      <section class="card"><h2>Перенос і резервна копія</h2><p>Один файл з усіма документами, справами, людьми та печатками. Щоб перенести дані на інший комп’ютер, збережіть файл переносу з паролем і відкрийте його там кнопкою «Відновити». Дані нікуди не надсилаються: файл ви переносите самі.</p><div class="row"><button class="btn" data-a="transfer">Файл переносу</button><button class="btn ghost" data-a="backup">Копія без пароля</button><button class="btn ghost" data-a="restore">Відновити</button></div></section>
      <section class="card" style="margin-top:16px"><h2>Кошик і автоматичні копії</h2><p>Видалене можна повернути протягом 30 днів. Копія всіх даних робиться сама раз на день і перед кожним відновленням.</p><div class="row"><button class="btn" data-a="trash">${UI.icon('bin')}Кошик</button><button class="btn ghost" data-a="snaps">Автоматичні копії</button></div></section></div></div>
      <form class="card" data-num style="margin-top:16px"><h2>Нумерація</h2><p class="small muted" style="margin:6px 0 14px">Як виглядає номер і з якого продовжити. Скільки цифр у «Наступному», стільки й буде: 001, 0001 або 1.</p>
        <div class="nums"><span>Документ</span><span>Перед номером</span><span>Наступний</span><span>Після номера</span><span>Вийде</span>${UI.state.numbering.map((r) => `<div data-label="${esc(r.label)}"><span><b>${esc(r.label)}</b><small>${esc(r.name)}</small></span><input name="pre" maxlength="20" value="${esc(r.pre)}" aria-label="Перед номером"><input name="next" maxlength="9" inputmode="numeric" value="${esc(r.next)}" aria-label="Наступний номер"><input name="post" maxlength="15" value="${esc(r.post)}" aria-label="Після номера"><span class="code"></span></div>`).join('')}</div>${numWarn(UI.state.numberingIssues)}<button class="btn pri">Зберегти нумерацію</button></form>
      <div class="row" style="margin-top:22px" data-rules><span class="small muted grow" title="${esc(rules.notes || 'Назви посад, видів документів і посилання на закони, які оновлює власник застосунку без нового випуску')}">Правила: ${rules.id ? `пакет ${esc(rules.id)} від ${esc(dt(rules.at))}` : 'вбудовані'}</span>${rules.id ? '<button class="btn sm ghost" data-a="builtin" title="Назви й посилання стануть такими, як у цій версії застосунку, доки не вийде новіший пакет">Повернути вбудовані</button>' : ''}</div>
      <div class="row" style="margin-top:8px"><span class="small muted grow">Феміда NG ${esc(version)} · автор By Richi · неофіційна збірка, сама не оновлюється</span></div>`;
    const saved = async (r) => { if (r === undefined) return; await UI.refresh(); UI.redraw(); UI.toast('Збережено.'); };
    const nums = $$('[data-label]', root);
    for (const row of nums) {
      const show = () => { const v = UI.read(row); $('.code', row).textContent = `${v.pre.trim()}${v.next.trim()}${v.post.trim()}`; };
      row.oninput = show;
      show();
    }
    $('[data-num]', root).onsubmit = async (e) => { e.preventDefault(); saved(await UI.call('saveNumbering', { rows: nums.map((row) => ({ label: row.dataset.label, ...UI.read(row) })) })); };
    wireProfile($('[data-me]', root));
    $('[data-me]', root).onsubmit = async (e) => { e.preventDefault(); saved(await UI.call('saveProfile', { side: settings.side, ...UI.read(e.target) })); };
    $('[data-set]', root).onsubmit = async (e) => { e.preventDefault(); saved(await UI.call('saveSettings', { phrase: $('[name=phrase]', e.target).value, verify: $('[type=checkbox]', e.target).checked })); };
    for (const b of $$('[data-cast-go]', root)) {
      b.onclick = () => UI.busy(b, async () => {
        if ((await UI.call('switchCharacter', { side: settings.side, id: b.dataset.castGo })) === undefined) return;
        await UI.refresh();
        UI.redraw();
        UI.toast(`Тепер ви — ${UI.state.settings.profiles[settings.side].name}.`);
      });
    }
    for (const b of $$('[data-cast-drop]', root)) {
      b.onclick = async () => {
        const c = settings.cast[settings.side].find((x) => x.id === b.dataset.castDrop);
        if (!c || !(await UI.confirm('Видалити персонажа?', `${c.name} зникне зі списку. Документи, які він уже підписав, лишаться в журналі.`, 'Видалити', true))) return;
        if ((await UI.call('removeCharacter', { side: settings.side, id: c.id })) === undefined) return;
        await UI.refresh();
        UI.redraw();
      };
    }
    const acts = {
      cast: async () => {
        const blank = { name: '', passport: '', position: UI.state.meta.sides[settings.side].positions[0], ministry: null };
        const ok = await UI.modal({
          title: 'Новий персонаж', ok: 'Додати й перейти',
          html: `${profileFields(settings.side, blank)}<p class="small muted">Поточний персонаж лишиться у списку, до нього можна повернутися.</p>`,
          onOpen: (b) => { wireProfile(b); $('[name=name]', b).focus(); },
          onOk: async (b) => (await UI.call('addCharacter', { side: settings.side, ...UI.read(b) })) !== undefined,
        });
        if (!ok) return;
        await UI.refresh();
        UI.redraw();
        UI.toast(`Тепер ви — ${UI.state.settings.profiles[settings.side].name}. Підпис і печатку можна додати в «Підпис і печатки».`);
      },
      report: async () => {
        const info = await UI.call('problemInfo');
        if (!info) return;
        let r;
        const sent = await UI.modal({
          title: 'Повідомити про проблему', ok: 'Надіслати', html: `<label class="f"><span class="l">Що сталося? <span class="req">*</span></span><textarea name="text" rows="6" maxlength="2000" placeholder="Що ви робили і що пішло не так"></textarea></label>
            <label class="f"><span class="l">Як з вами зв’язатися (Discord чи Telegram)</span><input name="contact" maxlength="100" placeholder="Необов’язково"></label>
            <div class="small muted" data-sends><b>Разом із вашим текстом буде надіслано лише це:</b><ul class="sends"><li>версія: Феміда NG ${esc(info.version)}</li><li>система: ${esc(info.os)}</li><li>остання помилка: ${info.error ? `<span class="raw">${esc(info.error)}</span>` : 'немає'}</li></ul>
            Повідомлення отримає розробник у Telegram через сервер бібліотеки. Документи, імена, посилання й шляхи до файлів не надсилаються.</div>`,
          onOk: async (b) => {
            const text = $('[name=text]', b);
            if (text.value.replace(/\s/g, '').length < 5) { UI.toast('Опишіть, що сталося: від 5 знаків.', { bad: true }); text.focus(); return false; }
            r = await UI.call('reportProblem', { text: text.value, contact: $('[name=contact]', b).value, error: info.error });
            return r !== undefined;
          },
        });
        if (!sent) return;
        UI.toast(r.sent ? 'Дякуємо! Повідомлення надіслано.' : 'Сервер звітів зараз недоступний, тож відкрилася форма на GitHub з вашим текстом. Надішліть її там.');
      },
      builtin: async () => {
        if (!(await UI.confirm('Повернути вбудовані правила?', 'Назви посад, видів документів і посилання на закони стануть такими, як у цій версії застосунку. Наступний новий пакет знову діятиме сам.', 'Повернути'))) return;
        if ((await UI.call('rulesBuiltin')) === undefined) return;
        await UI.refresh();
        UI.redraw();
        UI.toast('Діють вбудовані правила.');
      },
      dir: async () => { if (await UI.call('pickExportDir')) saved(true); }, open: () => UI.call('reveal', {}),
      backup: async () => { const r = await UI.call('backup'); if (r) UI.toast('Копію збережено. Адрес каналів Discord у ній немає.'); },
      transfer: async () => {
        let done = null;
        await UI.modal({
          title: 'Файл переносу', ok: 'Зберегти файл',
          html: `<p class="small muted" style="margin-bottom:14px">Файл буде зашифровано цим паролем. Без нього файл не відкрити, а відновити пароль неможливо. Канали Discord теж перенесуться.</p>
            <label class="f"><span class="l">Пароль <span class="req">*</span></span><input name="password" type="password" minlength="6" required autocomplete="new-password"></label>
            <label class="f"><span class="l">Ще раз</span><input name="again" type="password" autocomplete="new-password"></label>`,
          onOk: async (b) => {
            const { password, again } = UI.read(b);
            if (password.length < 6) { UI.toast('Пароль — щонайменше 6 знаків.', { bad: true }); return false; }
            if (password !== again) { UI.toast('Паролі не збігаються.', { bad: true }); return false; }
            done = await UI.call('backup', { sealed: true, password });
            return done !== undefined;
          },
        });
        if (done) UI.toast('Файл переносу збережено. Відкрийте його на іншому комп’ютері: Налаштування → Відновити.');
      },
      restore: async () => {
        if (!(await UI.confirm('Відновити дані?', 'Усі теперішні дані в застосунку буде замінено даними з файлу. Перед цим вони збережуться в автоматичних копіях.', 'Обрати файл'))) return;
        await UI.restoreFile();
      },
      trash: () => UI.trashModal(), snaps: () => UI.snapshotsModal(),
    };
    for (const b of $$('[data-a]', root)) b.onclick = () => UI.busy(b, acts[b.dataset.a]);
  };
})();
