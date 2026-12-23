/* Каркас: бічне меню й перехід між сторінками */
(() => {
  const { esc, $, $$ } = UI;
  const root = $('#app');
  const NAV = [['create', 'Створити', 'plus'], ['library', 'Бібліотека', 'star'], ['journal', 'Журнал', 'book'], ['cases', 'Справи', 'scale'], ['kfs', 'Кейс-файли', 'folder'], ['people', 'Люди', 'people'], ['staff', 'Кадри', 'badge'], ['sign', 'Підпис і печатки', 'pen'], ['publish', 'Публікація', 'send'], ['settings', 'Налаштування', 'gear']];
  const PARENT = { edit: 'create', doc: 'journal', sample: 'library', share: 'library', kf: 'kfs' };
  let now = ['create', {}];

  function showUpdate() {
    const box = $('[data-update]', root);
    if (!box || !UI.state.update) return;
    box.innerHTML = `<button class="btn pri" title="Застосунок закриється, оновиться й відкриється знову. Дані та чернетки лишаться">Оновити до ${esc(UI.state.update)}</button>`;
    const b = $('button', box);
    b.onclick = () => UI.busy(b, async () => { if ((await UI.call('installUpdate')) !== undefined) UI.toast('Оновлюю. Застосунок відкриється сам.'); });
  }

  function shell(page) {
    const { settings, docs, people, cases, pcases, kfs } = UI.state;
    const me = settings.profiles[settings.side];
    // Справи ведуть лише суд і прокуратура
    const nav = NAV.filter(([k]) => (k !== 'cases' || ['court', 'ogp'].includes(settings.side)) && (k !== 'library' || UI.state.library));
    const count = { journal: docs.length, people: people.length, kfs: kfs.length, cases: (settings.side === 'ogp' ? pcases : cases).length };
    document.body.dataset.side = settings.side;
    root.innerHTML = `<div class="shell"><nav class="side"><button class="who" data-go="settings"><img src="${UI.arms(settings.side)}" alt=""><span><b>${esc(me.name)}</b><small>${esc(UI.posTitle(me))}</small></span></button>
      ${nav.map(([k, name, icon]) => `<button class="nav${(PARENT[page] ?? page) === k ? ' on' : ''}" data-go="${k}">${UI.icon(icon)}${name}${count[k] ? `<i>${count[k]}</i>` : ''}</button>`).join('')}
      <div class="update" data-update></div><button class="nav" data-swap>${UI.icon('swap')}Змінити орган</button><div class="by">By Richi<br>неофіційна збірка</div></nav>
      <main class="main${PARENT[page] ? ' full' : ''}"></main></div>`;
    for (const b of $$('[data-go]', root)) b.onclick = () => UI.go(b.dataset.go);
    $('[data-swap]', root).onclick = async () => { await UI.leaveEditor(); await UI.leaveCase(); await UI.refresh(); UI.welcome(root); };
    showUpdate();
    return $('.main', root);
  }

  let going = 0;
  UI.go = async (page, arg = {}) => {
    // Куди йдемо, відомо одразу: подія ядра (jobs, rules), що прийшла під час переходу, не перемальовує попередню сторінку
    const seq = ++going;
    now = [page, arg];
    await UI.leaveEditor();
    await UI.leaveCase();
    await UI.refresh();
    // Поки чекали на ядро, почався інший перехід — сторінку покаже він
    if (seq !== going) return;
    if (!UI.state.settings.side || !UI.state.ready) { UI.welcome(root); return; }
    const main = shell(page);
    if (page === 'edit') UI.editor(main, arg);
    else await UI.pages[page](main, arg);
  };
  UI.redraw = () => UI.go(...now);

  // Перетягнутий у вікно файл не відкривається замість застосунку
  for (const t of ['dragover', 'drop']) window.addEventListener(t, (e) => e.preventDefault());
  window.addEventListener('unhandledrejection', (e) => UI.toast(`Щось пішло не так: ${e.reason?.message ?? e.reason}`, { bad: true }));

  // Заплановане надіслано чи пропущено — список на сторінці оновлюється сам
  window.femida.on('jobs', () => { if (now[0] === 'publish' && !$('.veil')) UI.redraw(); });
  // Прийшов новий пакет правил: назви й посилання в каталозі та налаштуваннях
  window.femida.on('rules', () => { if (['create', 'settings'].includes(now[0]) && !$('.veil')) UI.redraw(); });
  window.femida.on('open', (id) => { if (!$('.veil')) UI.go('doc', { id }); });

  window.femida.on('update', (version) => {
    if (UI.state) UI.state.update = version;
    showUpdate();
    UI.toast(`Вийшла версія ${version}. Натисніть «Оновити» в меню ліворуч.`);
  });

  // Файл даних був пошкоджений: людина має знати, звідки взялися дані на екрані
  const health = () => {
    if (UI.state?.health === 'bak') UI.toast('Файл даних був пошкоджений, тож відкрито попередню збережену версію. Перевірте останні документи. Старіші копії — у налаштуваннях.', { bad: true });
  };
  const first = location.hash.match(/^#doc=([\w-]+)$/);
  if (first) UI.go('doc', { id: first[1] }).then(health); else UI.go('create').then(health);
})();
