/* Публікація: місця (вебхуки Discord, канали, форум) і вікно надсилання документа */
(() => {
  const { esc, $, $$ } = UI;
  const KIND = {
    discord: { name: 'Discord: з мого акаунта', hint: 'Прав на сервері не треба, досить могти писати в каналі. Застосунок відкриває канал і копіює аркуші, а ви натискаєте Ctrl+V та Enter. Повідомлення — від вас', url: 'Посилання на канал', place: 'https://discord.com/channels/…', help: 'У Discord: правий клік на каналі → «Копіювати посилання».', text: '**{вид} № {номер}**\n{назва}' },
    webhook: { name: 'Discord: автоматично', hint: 'Документи йдуть у канал самі, одразу або в призначений час. Адресу каналу один раз дає керівник сервера, а вам прав не треба', url: 'Адреса вебхука', place: 'https://discord.com/api/webhooks/…', help: 'Попросіть її в керівника сервера: налаштування каналу → Інтеграції → Вебхуки → Новий вебхук → Копіювати URL. Нікому її не показуйте: хто має адресу, той може писати в канал.', text: '**{вид} № {номер}**\n{назва}' },
    forum: { name: 'Форум або сайт NG', hint: 'Відкриє сторінку у вашому браузері, де ви вже ввійшли', url: 'Адреса теми або розділу', place: 'https://forum.ng-gta5.com/…', help: 'Відкрийте потрібну тему у браузері й скопіюйте адресу.', text: '{текст}' },
  };
  const FORUM = [['https://forum.ng-gta5.com/forums/411', 'Розділ: Офіс Генерального прокурора'], ['https://forum.ng-gta5.com/threads/1080', 'Тема: Електронна приймальня прокуратури'], ['https://forum.ng-gta5.com/forums/412', 'Розділ: Судова влада'], ['https://forum.ng-gta5.com/threads/1100', 'Тема: Суд першої інстанції']];
  const VARS = ['{вид}', '{номер}', '{назва}', '{дата}', '{підписант}', '{посада}', '{текст}'];

  const fill = (t, d) => {
    const plain = t.kind === 'forum' ? Paper.plain(d).replaceAll('**', '') : Paper.plain(d);
    const v = { '{вид}': d.heading?.[0] ?? '', '{номер}': d.regNo, '{назва}': Paper.titleOf(d), '{дата}': Paper.dlong(d.publishedAt), '{підписант}': d.signerName, '{посада}': d.signerTitle, '{текст}': plain };
    return (s) => String(s ?? '').replace(/\{[^{}]+\}/g, (k) => v[k] ?? k).trim();
  };
  const STATE = {
    wait: (j) => `<span class="chip dim">${j.auto ? 'надішлеться' : 'нагадаю'}</span>`, sending: () => '<span class="chip dim">надсилаю…</span>', remind: () => '<span class="chip warn">час публікувати</span>',
    missed: () => '<span class="chip warn">пропущено</span>', failed: () => '<span class="chip bad">не надіслано</span>',
  };
  const EDIT = '<button type="button" class="btn sm ghost" data-edit>Змінити</button>';
  const fits = (t, type) => !t.types.length || t.types.includes(type);

  // ───────── місце публікації ─────────
  UI.targetModal = async (t = null) => {
    const types = UI.state.catalogue.map((x) => [x.key, x.title]);
    let kind = t?.kind ?? 'discord';
    let ref = '';
    let attempt = 0;
    return UI.modal({
      title: t ? 'Місце публікації' : 'Нове місце публікації', wide: true,
      html: `<label class="f"><span class="l">Куди</span><select name="kind">${UI.opts(Object.entries(KIND).map(([k, x]) => [k, x.name]), kind)}</select><span class="h" data-hint></span></label>
        <label class="f"><span class="l">Назва <span class="req">*</span></span><input name="name" maxlength="80" placeholder="Напр.: ДВВ, канал «постанови»" value="${esc(t?.name)}"></label>
        <label class="f"><span class="l"><span data-url></span> <span class="req" data-must>*</span></span><input name="url" maxlength="500" autocomplete="off" list="dl-forum" value="${esc(t?.url)}"><datalist id="dl-forum"></datalist><span class="h" data-help></span></label>
        <div class="f" data-hook${UI.state.discord ? '' : ' hidden'}><div class="row"><button type="button" class="btn sm" data-login>${UI.icon('send')}${t?.ready && t.kind === 'webhook' ? 'Обрати інший канал' : 'Увійти через Discord'}</button><span class="small" data-who>${t?.ready && t.kind === 'webhook' ? 'Канал підключено.' : ''}</span></div><span class="h">Якщо ви керуєте сервером, адреса не потрібна: увійдіть і оберіть канал. Пароль застосунок не бачить. Потрібне право «Керувати сервером».</span></div>
        <div class="cols" data-hook><label class="f"><span class="l">Від чийого імені</span><input name="author" maxlength="80" placeholder="${esc(UI.state.settings.profiles[UI.state.settings.side].name)}" value="${esc(t?.author)}"></label><label class="f"><span class="l">Аватар (посилання)</span><input name="avatar" maxlength="500" placeholder="https://…" value="${esc(t?.avatar)}"></label></div>
        <label class="f" data-thread><span class="l">Назва теми (лише для форум-каналу Discord)</span><input name="thread" maxlength="100" placeholder="Напр.: {номер} — {назва}" value="${esc(t?.thread)}"></label>
        <label class="f"><span class="l">Текст повідомлення</span><textarea name="text" rows="4" maxlength="4000">${esc(t ? t.text : KIND[kind].text)}</textarea><span class="h">Підставляються самі: ${VARS.join(' ')}. Перед надсиланням текст можна змінити.</span></label>
        <details class="more"${t?.types.length ? ' open' : ''}><summary>Лише для певних документів</summary><div>${types.map(([k, name]) => `<label class="check"><input type="checkbox" data-type="${esc(k)}"${t?.types.includes(k) ? ' checked' : ''}><span>${esc(name)}</span></label>`).join('')}<p class="small muted">Нічого не позначено — для всіх.</p></div></details>
        <label class="check" data-onrow><input type="checkbox" data-on${t?.on === false ? '' : ' checked'}><span>Одразу позначати у вікні публікації</span></label>`,
      onOpen: (b) => {
        const el = (n) => $(`[name=${n}]`, b);
        const sync = () => {
          const x = KIND[el('kind').value];
          // Шаблон змінюється разом із видом, якщо його не правили
          if (el('text').value === KIND[kind].text) el('text').value = x.text;
          kind = el('kind').value;
          const hook = kind === 'webhook';
          $('[data-hint]', b).textContent = x.hint;
          $('[data-url]', b).textContent = x.url;
          $('[data-must]', b).classList.toggle('hidden', hook && UI.state.discord);
          for (const el2 of $$('[data-hook]', b)) el2.classList.toggle('hidden', !hook);
          if (!UI.state.discord) $('[data-login]', b).closest('.f').classList.add('hidden');
          $('[data-help]', b).textContent = x.help;
          el('url').placeholder = hook && t?.kind === 'webhook' && t.ready ? 'Збережено. Впишіть нову, щоб замінити' : x.place;
          $('datalist', b).innerHTML = kind === 'forum' ? FORUM.map(([u, l]) => `<option value="${u}">${esc(l)}</option>`).join('') : '';
          $('[data-thread]', b).classList.toggle('hidden', !hook);
          $('[data-onrow]', b).classList.toggle('hidden', !hook);
        };
        $('[data-login]', b).onclick = async () => {
          // Нове натискання починає вхід заново, відповідь попереднього вже не потрібна
          const n = (attempt += 1);
          const who = $('[data-who]', b);
          who.textContent = 'Чекаю на вибір каналу у браузері…';
          const r = await UI.ask('discordLogin');
          if (n !== attempt || !b.isConnected) return;
          who.textContent = r.ok ? `Канал підключено${r.value.author ? `: ${r.value.author}` : ''}.` : r.error;
          if (!r.ok) return;
          ref = r.value.ref;
          el('url').value = '';
          if (r.value.author) el('author').value = r.value.author;
          el('avatar').value = r.value.avatar;
          el('name').focus();
        };
        el('kind').onchange = sync;
        sync();
      },
      onOk: async (b) => Boolean(await UI.call('saveTarget', {
        id: t?.id, ...UI.read(b), ref: kind === 'webhook' && !$('[name=url]', b).value.trim() ? ref : '', thread: kind === 'webhook' ? $('[name=thread]', b).value : '',
        // Види, які видає інша посада, лишаються позначеними
        types: [...(t?.types ?? []).filter((k) => !types.some(([x]) => x === k)), ...$$('[data-type]:checked', b).map((x) => x.dataset.type)], on: $('[data-on]', b).checked,
      })),
    });
  };

  UI.pages.publish = (root) => {
    const { targets, jobs, settings } = UI.state;
    const again = async () => { await UI.refresh(); UI.redraw(); };
    root.innerHTML = `<div class="head"><div class="grow"><h1>Публікація</h1><p>Куди надсилати готові документи: канали Discord на різних серверах, форум і сайт NG.</p></div><button class="btn pri" data-new>${UI.icon('plus')}Додати місце</button></div>
      ${targets.length ? `<div class="list">${targets.map((t) => `<div class="entry"><span class="t"><b>${esc(t.name)}</b><small>${esc(KIND[t.kind].name)}${t.types.length ? ` · видів документів: ${t.types.length}` : ''}</small></span>${t.ready ? '' : '<span class="chip warn">впишіть адресу</span>'}
        ${t.kind === 'webhook' ? `<button class="btn sm ghost" data-check="${esc(t.id)}">Перевірити</button>` : `<button class="btn sm ghost" data-open="${esc(t.id)}">Відкрити</button>`}<button class="btn sm" data-edit="${esc(t.id)}">Змінити</button><button class="btn sm ghost" data-drop="${esc(t.id)}" title="Видалити" aria-label="Видалити">${UI.icon('bin')}</button></div>`).join('')}</div>`
    : `<div class="two">${Object.values(KIND).map((x) => `<section class="card"><h2>${esc(x.name)}</h2><p>${esc(x.hint)}.</p></section>`).join('')}</div>`}
      ${jobs.length ? `<div class="group"><h2>Заплановано</h2></div><div class="list">${jobs.map((j) => `<div class="entry" data-job="${esc(j.id)}"><span class="no">${esc(j.regNo)}</span><span class="t"><b>${esc(j.target)}</b><small>${esc(Paper.dt(j.at))}${j.error ? ` · ${esc(j.error)}` : ''}</small></span>${STATE[j.state](j)}
        <button class="btn sm" data-now>${j.auto ? 'Надіслати зараз' : 'Відкрити документ'}</button><button class="btn sm ghost" data-move>Змінити час</button><button class="btn sm ghost" data-rm title="Прибрати" aria-label="Прибрати">${UI.icon('bin')}</button></div>`).join('')}</div>
        <label class="check" style="margin-top:12px"><input type="checkbox" data-auto${settings.autostart ? ' checked' : ''}><span>Запускати застосунок разом із ${UI.state.os ?? 'Windows'}, поки є заплановане</span></label>` : ''}
      <p class="small muted" style="margin-top:18px">Паролів застосунок не питає і не зберігає. Доступ до каналів зашифровано ключем вашого облікового запису ${UI.state.os ?? 'Windows'}. У звичайну копію він не потрапляє, у файл переносу — лише під вашим паролем.</p>`;
    for (const box of $$('[data-job]', root)) {
      const j = jobs.find((x) => x.id === box.dataset.job);
      const run = (name, arg) => async () => { if ((await UI.call(name, { id: j.id, ...arg })) !== undefined) await again(); };
      $('[data-now]', box).onclick = j.auto ? run('sendJob') : () => UI.go('doc', { id: j.doc });
      $('[data-rm]', box).onclick = run('removeJob');
      $('[data-move]', box).onclick = async () => {
        const yes = await UI.modal({ title: `Коли надіслати ${j.regNo}`, html: `<label class="f"><span class="l">Дата й час (за Києвом)</span><input type="datetime-local" value="${UI.localTime(Math.max(j.at, Date.now()))}"></label>`, onOk: async (b) => (await UI.call('moveJob', { id: j.id, at: $('input', b).value })) !== undefined });
        if (yes) await again();
      };
    }
    const auto = $('[data-auto]', root);
    if (auto) auto.onchange = () => UI.call('saveAutostart', { on: auto.checked });
    $('[data-new]', root).onclick = async () => { if (await UI.targetModal()) again(); };
    for (const b of $$('[data-edit]', root)) b.onclick = async () => { if (await UI.targetModal(targets.find((t) => t.id === b.dataset.edit))) again(); };
    for (const b of $$('[data-open]', root)) b.onclick = () => UI.call('openTarget', { target: b.dataset.open });
    for (const b of $$('[data-check]', root)) b.onclick = () => UI.busy(b, async () => { const r = await UI.call('checkTarget', { target: b.dataset.check }); if (r) UI.toast('Працює: канал приймає документи.'); });
    for (const b of $$('[data-drop]', root)) b.onclick = async () => {
      if (!(await UI.confirm('Видалити місце публікації?', 'Заплановане в це місце теж зникне. Уже надіслані повідомлення лишаться.', 'Видалити', true))) return;
      if ((await UI.call('removeRow', { list: 'targets', id: b.dataset.drop })) !== undefined) again();
    };
  };

  // ───────── публікація документа ─────────
  /** Вікно публікації. count — скільки аркушів у документі, keep — уписане у вікні до зміни місць. */
  UI.publish = async (d, count, keep = { at: '', rows: new Map(), sent: (d.sent ?? []).map((x) => [x.target, x.at]) }) => {
    const targets = UI.state.targets.filter((t) => fits(t, d.type));
    if (!targets.length) {
      if (await UI.confirm('Ще немає куди публікувати', UI.state.targets.length ? 'Для цього виду документа не позначено жодного місця.' : 'Додайте канал Discord або тему на форумі NG — один раз, далі вона буде у списку.', 'До місць публікації')) UI.go('publish');
      return;
    }
    const sent = new Map(keep.sent);
    let next = null;
    const hooks = targets.filter((t) => t.kind === 'webhook');
    const manual = targets.filter((t) => t.kind !== 'webhook');
    const plan = new Map(UI.state.jobs.filter((j) => j.doc === d.id && j.state === 'wait').map((j) => [j.to, j.at]));
    const planned = (at) => `<span class="chip">на ${esc(Paper.dt(at))}</span>`;
    const chip = (t) => (plan.has(t.id) ? planned(plan.get(t.id)) : sent.has(t.id) ? `<span class="chip ok">${esc(Paper.dt(sent.get(t.id)))}</span>` : '');
    const body = (t) => `<details class="more"><summary>Текст повідомлення</summary><div><label class="f"><textarea rows="5" data-text aria-label="Текст повідомлення">${esc(fill(t, d)(t.text))}</textarea></label>${t.thread ? `<label class="f"><span class="l">Назва теми</span><input data-thread maxlength="100" value="${esc(fill(t, d)(t.thread).slice(0, 100))}"></label>` : ''}</div></details>`;
    const later = async (box, at) => {
      const r = await UI.ask('schedule', { id: d.id, target: box.dataset.t, text: $('[data-text]', box).value, thread: $('[data-thread]', box)?.value ?? '', at });
      if (r.ok) $('[data-s]', box).innerHTML = planned(r.value.at);
      return r;
    };
    await UI.modal({
      title: `Опублікувати ${d.regNo}`, wide: true, ok: hooks.length ? 'Надіслати позначене' : 'Готово', cancel: hooks.length ? 'Закрити' : '',
      html: `${d.public === false ? '<p class="note warn" style="margin-bottom:12px">Документ для службового користування: перевірте, чи це закритий канал.</p>' : ''}
        <label class="f"><span class="l">Коли (за Києвом)</span><input type="datetime-local" data-at min="${UI.localTime(Date.now())}"><span class="h">Порожньо — зараз. Для запланованого комп’ютер має бути ввімкнений; вікно можна закрити, застосунок лишиться біля годинника.</span></label>
        ${hooks.map((t) => `<section class="dest" data-t="${esc(t.id)}"><div class="row"><label class="check grow"><input type="checkbox"${t.on && t.ready && !sent.has(t.id) && !plan.has(t.id) ? ' checked' : ''}${t.ready ? '' : ' disabled'}><span><b>${esc(t.name)}</b></span></label><span data-s>${t.ready ? chip(t) : '<span class="chip warn">впишіть адресу</span>'}</span>${EDIT}</div>${body(t)}</section>`).join('')}
        ${manual.length ? `<div class="group"><h2>У своєму акаунті</h2></div><p class="small">Канал Discord: «Відкрити» копіює аркуші, у каналі натисніть Ctrl+V та Enter. Форум: «Відкрити» копіює текст. Аркуші можна й перетягнути мишею.</p>
          <div class="row" style="margin-bottom:12px"><span class="btn drag" draggable="true" data-drag>${UI.icon('copy')}Перетягніть: ${count > 1 ? `аркушів ${count}` : 'аркуш'}</span><button type="button" class="btn sm ghost" data-sheets>${count > 1 ? 'Копіювати всі аркуші' : 'Копіювати аркуш'}</button></div>
          ${manual.map((t) => `<section class="dest" data-t="${esc(t.id)}"><div class="row"><b class="grow">${esc(t.name)}</b><span data-s>${chip(t)}</span><button type="button" class="btn sm pri" data-open>Відкрити</button><button type="button" class="btn sm ghost" data-copy>Копіювати текст</button><button type="button" class="btn sm ghost" data-remind>Нагадати</button><button type="button" class="btn sm ghost" data-done>Опубліковано</button>${EDIT}</div>${body(t)}</section>`).join('')}` : ''}
        <button type="button" class="btn sm ghost" data-add>${UI.icon('plus')}Додати місце</button>`,
      onOpen: (b, close) => {
        const at = $('[data-at]', b);
        const inputs = (box) => [$('.check input', box), $('[data-text]', box), $('[data-thread]', box)];
        const snap = (box) => inputs(box).map((x) => x && (x.type === 'checkbox' ? x.checked : x.value));
        const initial = new Map($$('.dest', b).map((box) => [box.dataset.t, snap(box)]));
        at.value = keep.at;
        for (const box of $$('.dest', b)) {
          inputs(box).forEach((x, i) => {
            const v = keep.rows.get(box.dataset.t)?.[i];
            if (!x || x.disabled || v === undefined) return;
            if (x.type === 'checkbox') x.checked = v; else x.value = v;
          });
        }
        // Місце змінюється просто звідси: вікно відкривається знову, уписане для інших місць лишається
        const change = async (t) => {
          if ($('[data-ok]', b.parentElement).disabled || !(await UI.targetModal(t))) return;
          await UI.refresh();
          const rows = new Map($$('.dest', b).filter((box) => box.dataset.t !== t?.id).map((box) => [box.dataset.t, snap(box).map((v, i) => (v === initial.get(box.dataset.t)[i] ? undefined : v))]));
          next = { at: at.value, rows, sent: [...sent] };
          close(true);
        };
        for (const x of $$('[data-edit]', b)) x.onclick = () => change(targets.find((t) => t.id === x.closest('.dest').dataset.t));
        $('[data-add]', b).onclick = () => change(null);
        if (hooks.length) {
          at.oninput = () => { $('[data-ok]', b.parentElement).textContent = at.value ? 'Запланувати позначене' : 'Надіслати позначене'; };
          at.oninput();
        }
        const drag = $('[data-drag]', b);
        if (drag) {
          // Файли готуються заздалегідь: перетягування починається миттєво
          UI.call('prepareDrag', { id: d.id });
          const sheets = $('[data-sheets]', b);
          sheets.onclick = () => UI.busy(sheets, async () => { if ((await UI.call('copySheets', { id: d.id })) !== undefined) UI.toast('Скопійовано: вставте через Ctrl+V.'); });
          drag.ondragstart = (e) => { e.preventDefault(); window.femida.drag(d.id); };
        }
        for (const box of $$('.dest', b)) {
          const id = box.dataset.t;
          const open = $('[data-open]', box);
          if (!open) continue;
          const chat = targets.find((t) => t.id === id).kind === 'discord';
          open.onclick = () => UI.busy(open, async () => {
            if (chat && (await UI.call('copySheets', { id: d.id })) === undefined) return;
            if ((await UI.call('openTarget', { target: id, text: chat ? '' : $('[data-text]', box).value })) !== undefined) UI.toast(chat ? 'Аркуші скопійовано: у каналі натисніть Ctrl+V та Enter.' : 'Текст скопійовано: вставте через Ctrl+V.');
          });
          const copy = $('[data-copy]', box);
          copy.onclick = () => UI.busy(copy, async () => { if ((await UI.call('copyText', { text: $('[data-text]', box).value })) !== undefined) UI.toast('Текст скопійовано: вставте через Ctrl+V.'); });
          const remind = $('[data-remind]', box);
          remind.onclick = () => UI.busy(remind, async () => {
            if (!at.value) { UI.toast('Вкажіть угорі, коли нагадати.', { bad: true }); at.focus(); return; }
            const r = await later(box, at.value);
            if (r.ok) UI.toast(`Нагадаю сповіщенням ${UI.state.os ?? 'Windows'}.`); else UI.toast(r.error, { bad: true });
          });
          $('[data-done]', box).onclick = async () => {
            if ((await UI.call('markSent', { id: d.id, target: id })) === undefined) return;
            sent.set(id, Date.now());
            $('[data-s]', box).innerHTML = '<span class="chip ok">опубліковано</span>';
          };
        }
      },
      onOk: async (b) => {
        if (!hooks.length) return true;
        const list = $$('.dest', b).filter((x) => $('.check input:checked', x));
        if (!list.length) { UI.toast('Позначте, куди надіслати.', { bad: true }); return false; }
        const repeat = list.filter((x) => sent.has(x.dataset.t));
        if (repeat.length && !(await UI.confirm('Надіслати ще раз?', 'У позначеному місці цей документ уже є. Старе повідомлення лишиться.', 'Надіслати ще раз'))) return false;
        const at = $('[data-at]', b).value;
        let bad = 0;
        for (const x of list) {
          if (at) {
            const r = await later(x, at);
            if (r.ok) $('.check input', x).checked = false; else { bad += 1; UI.toast(r.error, { bad: true }); }
            continue;
          }
          const s = $('[data-s]', x);
          s.innerHTML = '<span class="chip dim">надсилаю…</span>';
          const r = await UI.ask('send', { id: d.id, target: x.dataset.t, text: $('[data-text]', x).value, thread: $('[data-thread]', x)?.value ?? '' });
          s.innerHTML = r.ok ? '<span class="chip ok">надіслано</span>' : '<span class="chip bad">не надіслано</span>';
          if (r.ok) { sent.set(x.dataset.t, Date.now()); $('.check input', x).checked = false; } else { bad += 1; UI.toast(r.error, { bad: true }); }
        }
        if (bad) return false;
        UI.toast(`${at ? 'Заплановано' : 'Надіслано'}${list.length > 1 ? `, місць: ${list.length}` : ''}.`);
        return !manual.length;
      },
    });
    await UI.redraw();
    if (next) await UI.publish(d, count, next);
  };
})();
