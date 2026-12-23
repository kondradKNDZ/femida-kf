/* Кошик і автоматичні копії: повернути видалене або всі дані на попередній день */
(() => {
  const { esc, $, $$ } = UI;
  const dt = Paper.dt;
  const KIND = { docs: 'документ', drafts: 'чернетка', cases: 'судова справа', pcases: 'справа прокуратури', people: 'людина', stamps: 'печатка або штамп', outside: 'документ колеги', kfs: 'кейс-файл' };

  /** Повернути запис із кошика; true — повернуто. */
  const back = async (id) => {
    const r = await UI.call('restoreTrash', { id });
    if (!r) return false;
    UI.toast(r.warn || 'Повернуто.', { bad: Boolean(r.warn) });
    return true;
  };
  /** Сповіщення після видалення з кнопкою «Повернути». */
  UI.undoToast = (r, text = 'Видалено.') => {
    if (!r?.trash) return;
    UI.toast(text, { act: { label: 'Повернути', run: async () => { if (await back(r.trash) && !$('.veil')) UI.redraw(); } } });
  };

  UI.trashModal = async () => {
    const rows = await UI.call('trash');
    if (!rows) return;
    let changed = false;
    await UI.modal({
      title: 'Кошик', ok: 'Готово', cancel: '', wide: true,
      html: rows.length ? `<p class="small muted" style="margin-bottom:12px">Видалене зберігається 30 днів. Тут видалене в цьому органі та спільне для всіх: люди, справи, штампи.</p><div class="list">${rows.map((t) => `<div class="entry" data-row="${esc(t.id)}"><span class="t"><b>${esc(t.name)}</b><small>${esc(KIND[t.list] ?? '')} · видалено ${esc(dt(t.at))}</small></span><button type="button" class="btn sm" data-put="${esc(t.id)}">Повернути</button></div>`).join('')}</div><div class="row" style="margin-top:14px"><button type="button" class="btn sm ghost" data-empty>${UI.icon('bin')}Очистити кошик</button></div>`
        : '<p>Кошик порожній.</p>',
      onOpen: (b, close) => {
        for (const x of $$('[data-put]', b)) x.onclick = () => UI.busy(x, async () => { if (await back(x.dataset.put)) { changed = true; $(`[data-row="${x.dataset.put}"]`, b)?.remove(); } });
        const e = $('[data-empty]', b);
        if (e) e.onclick = async () => {
          if (!(await UI.confirm('Очистити кошик?', 'Повернути ці записи з кошика вже не вийде. В автоматичних копіях за попередні дні вони ще лишатимуться, доки їх не замінять новіші.', 'Очистити', true))) return;
          if ((await UI.call('emptyTrash')) !== undefined) close(true);
        };
      },
    });
    if (changed) UI.redraw();
  };

  /** Вибір автоматичної копії; true — дані відновлено. */
  UI.snapshotsModal = async () => {
    const rows = await UI.call('snapshots');
    if (!rows) return false;
    let done = false;
    await UI.modal({
      title: 'Автоматичні копії', ok: 'Закрити', cancel: '', wide: true,
      html: rows.length ? `<p class="small muted" style="margin-bottom:12px">Застосунок сам робить копію раз на день і перед кожним відновленням. Копії лежать лише на цьому комп’ютері.</p><div class="list">${rows.map((s) => `<div class="entry"><span class="t"><b>${esc(dt(s.at))}</b><small>${s.kind === 'before' ? 'перед відновленням' : 'щоденна'} · документів: ${esc(s.docs)}, людей: ${esc(s.people)}</small></span><button type="button" class="btn sm" data-snap="${esc(s.id)}">Відновити</button></div>`).join('')}</div>`
        : '<p>Копій ще немає. Перша з’явиться сама, коли в застосунку будуть дані.</p>',
      onOpen: (b, close) => {
        for (const x of $$('[data-snap]', b)) {
          x.onclick = () => UI.busy(x, async () => {
            const s = rows.find((r) => r.id === x.dataset.snap);
            if (!(await UI.confirm('Відновити цю копію?', `Усі дані стануть такими, як ${dt(s.at)}. Теперішні спершу збережуться окремою копією, тож це можна скасувати. Заплановані публікації зникнуть.`, 'Відновити'))) return;
            if ((await UI.call('restoreSnapshot', { id: s.id })) === undefined) return;
            done = true;
            close(true);
          });
        }
      },
    });
    if (!done) return false;
    await UI.refresh();
    UI.toast('Дані відновлено.');
    UI.go('create');
    return true;
  };

  /** Відновити з файлу: звичайна копія або файл переносу з паролем. */
  UI.restoreFile = async () => {
    const r = await UI.call('restore');
    if (!r) return;
    if (r.locked && !(await UI.modal({
      title: 'Пароль файлу переносу', ok: 'Відкрити',
      html: '<label class="f"><span class="l">Пароль</span><input name="password" type="password" autocomplete="current-password"></label>',
      onOk: async (b) => (await UI.call('restoreUnlock', UI.read(b))) !== undefined,
    }))) { UI.call('restoreCancel'); return; }
    await UI.refresh();
    UI.toast('Дані відновлено.');
    UI.go('create');
  };
})();
