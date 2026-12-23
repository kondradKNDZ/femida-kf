/* Кейс-файли: картка, матеріали (документи журналу, зображення, PDF) і один готовий PDF */
(() => {
  const { esc, $, $$ } = UI;
  const Pages = UI.pages;
  const dt = Paper.dt;
  const size = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} МБ` : `${Math.max(1, Math.round(n / 1000))} КБ`);
  const PICTURE = ['image/png', 'image/jpeg', 'image/webp'];
  let current = null;

  /** Незбережене в картці — на диск (перехід на іншу сторінку чи закриття вікна). */
  UI.leaveCase = async () => { const c = current; current = null; if (c) { c.stop(); await c.flush(); } };
  window.addEventListener('beforeunload', () => { if (current?.dirty()) window.femida.flush(current.payload(), 'saveKf'); });

  /** Кейс-файл справи: відкрити наявний або створити з її документами. */
  UI.openCase = async (arg = {}) => {
    const r = await UI.call('createKf', arg);
    if (r) UI.go('kf', { id: r.id });
  };
  /** Додати підписаний документ у кейс-файл. */
  UI.toCase = async (doc) => {
    const { kfs } = UI.state;
    let id = '';
    const ok = !kfs.length || await UI.modal({
      title: 'До кейс-файлу', ok: 'Додати', html: `<label class="f"><span class="l">Кейс-файл</span><select>${UI.opts([...kfs.map((k) => [k.id, `${k.no}${k.title ? ` — ${k.title}` : ''}${k.docs.includes(doc) ? ' (документ уже там)' : ''}`]), ['', '+ Новий кейс-файл']], kfs[0].id)}</select></label>`,
      onOk: (b) => { id = $('select', b).value; },
    });
    if (!ok) return;
    if (!id) { UI.openCase({ docs: [doc] }); return; }
    if ((await UI.call('addKfDocs', { id, docs: [doc] })) !== undefined) UI.go('kf', { id });
  };

  // ───────── список ─────────
  Pages.kfs = (root) => {
    const rows = UI.state.kfs;
    const add = `<button class="btn pri" data-new>${UI.icon('plus')}Новий кейс-файл</button>`;
    root.innerHTML = `${UI.head('Кейс-файли', 'Усі матеріали справи одним PDF: титул з описом, документи, скріншоти доказів і чужі PDF.', rows.length ? add : '')}
      ${rows.length ? '<div class="tools"><input type="search" placeholder="Номер, назва або підозрюваний" aria-label="Пошук"></div><div class="list"></div>' : UI.empty('Кейс-файлів ще немає', 'Створіть порожній або відкрийте його зі справи: її документи додадуться самі.', add)}`;
    $('[data-new]', root).onclick = (e) => UI.busy(e.currentTarget, () => UI.openCase());
    const box = $('.list', root);
    if (!box) return;
    const q = $('input', root);
    const draw = () => {
      box.innerHTML = rows.filter((k) => UI.hasText(q.value, k.no, k.title, k.suspects)).map((k) => `<div class="entry"><span class="no">${esc(k.no)}</span><span class="t"><b>${esc(k.title || 'Без назви')}</b><small>${esc([k.suspects, `матеріалів: ${k.count}`, `змінено ${dt(k.updatedAt)}`].filter(Boolean).join(' · '))}</small></span>${k.made ? `<span class="chip ${k.made.at >= k.updatedAt ? 'ok' : 'warn'}">${k.made.at >= k.updatedAt ? 'сформовано' : 'змінено після формування'}</span>` : '<span class="chip dim">не сформовано</span>'}<button class="btn sm" data-open="${esc(k.id)}">Відкрити</button><button class="btn sm ghost" data-drop="${esc(k.id)}" title="Видалити кейс-файл" aria-label="Видалити кейс-файл">${UI.icon('bin')}</button></div>`).join('') || UI.empty('Нічого не знайдено', 'Змініть пошук.');
      for (const b of $$('[data-open]', box)) b.onclick = () => UI.go('kf', { id: b.dataset.open });
      for (const b of $$('[data-drop]', box)) b.onclick = () => UI.dropRow('kfs', b.dataset.drop, 'Видалити кейс-файл?', 'Документи лишаться в журналі, сформований PDF — у папці. Кейс-файл можна повернути з кошика 30 днів.');
    };
    q.oninput = draw;
    draw();
  };

  // ───────── зображення ─────────
  /** Скріншот чи фото → JPEG до 1800 px: читається на аркуші, а файл не роздувається. */
  const shrink = (src) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('Не вдалося відкрити зображення. Підходять PNG, JPG або WEBP.'));
    img.onload = () => {
      const k = Math.min(1, 1800 / Math.max(img.width, img.height));
      const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(img.width * k)), height: Math.max(1, Math.round(img.height * k)) });
      const x = c.getContext('2d');
      x.fillStyle = '#fff';
      x.fillRect(0, 0, c.width, c.height);
      x.imageSmoothingQuality = 'high';
      x.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.src = src;
  });
  const read = (file) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error(`Не вдалося прочитати файл «${file.name}».`));
    r.readAsDataURL(file);
  });

  // ───────── картка ─────────
  Pages.kf = async (root, { id }) => {
    let k = await UI.call('kf', { id });
    if (!k) { UI.go('kfs'); return; }
    root.innerHTML = `<div class="work">
      <section class="card pane"><div class="top"><button class="btn sm ghost" data-back title="До кейс-файлів" aria-label="До кейс-файлів">${UI.icon('back')}</button><h2>Кейс-файл</h2><span class="chip" data-no>${esc(k.no)}</span></div>
        <div class="scroll"><div data-items></div>
          <div class="group" style="margin-top:22px"><h2>Картка</h2></div><div data-card>
          <div class="cols"><label class="f wide"><span class="l">Назва або суть справи <span class="req">*</span></span><input name="title" maxlength="200" value="${esc(k.title)}"></label>
          <label class="f"><span class="l">Номер</span><input name="no" maxlength="40" value="${esc(k.no)}"></label>
          <label class="f"><span class="l">Дата початку</span><input name="openedAt" type="date" max="2099-12-31" value="${esc(UI.localTime(k.openedAt).slice(0, 10))}"></label>
          <label class="f"><span class="l">Орган розслідування</span><input name="agency" maxlength="120" list="dl-agency" value="${esc(k.agency)}"><datalist id="dl-agency">${k.agencies.map((x) => `<option value="${esc(x)}">`).join('')}</datalist></label>
          <label class="f"><span class="l">Кому передається</span><input name="to" maxlength="120" value="${esc(k.to)}" placeholder="Напр.: Офіс Генерального прокурора"></label></div>
          <div class="f"><span class="l">Підозрювані</span><div data-suspects></div><button type="button" class="btn sm" data-add-suspect>${UI.icon('plus')}Додати підозрюваного</button></div>
          <label class="f"><span class="l">Правова кваліфікація</span><textarea name="articles" rows="2" placeholder="Статті, кожна з нового рядка">${esc(k.articles)}</textarea></label>
          <label class="f"><span class="l">Обставини</span><textarea name="story" rows="6">${esc(k.story)}</textarea></label>
          <label class="f"><span class="l">Докази та пояснення</span><textarea name="proof" rows="4" placeholder="Що підтверджують скріншоти, відео, посилання на записи">${esc(k.proof)}</textarea></label></div></div>
        <div class="bot"><div class="note" data-note></div><button class="btn pri" data-make>${UI.icon('folder')}Сформувати PDF</button></div></section>
      <section class="card pane desk"><div class="scroll" data-desk></div></section></div>
      <input type="file" multiple accept="image/png,image/jpeg,image/webp,application/pdf" class="hidden" data-file>`;
    const desk = $('[data-desk]', root);
    const note = $('[data-note]', root);
    const card = $('[data-card]', root);
    const paint = () => { const top = desk.scrollTop; Paper.show(desk, k.sheet); desk.scrollTop = top; };

    const suspects = $('[data-suspects]', root);
    const suspect = (s = {}) => {
      const el = document.createElement('div');
      el.className = 'pick';
      el.style.marginBottom = '8px';
      el.innerHTML = `<span class="duo"><input data-n placeholder="Ім’я та прізвище" maxlength="80" list="dl-kf-people" value="${esc(s.name)}"><input data-p placeholder="Паспорт" maxlength="20" inputmode="numeric" value="${esc(s.passport)}"></span><button type="button" class="btn" title="Прибрати" aria-label="Прибрати">${UI.icon('bin')}</button>`;
      $('[data-n]', el).addEventListener('input', () => { const p = UI.state.people.find((x) => x.name === $('[data-n]', el).value.trim()); if (p?.passport) $('[data-p]', el).value = p.passport; });
      $('button', el).onclick = () => { el.remove(); changed(); };
      suspects.append(el);
      return el;
    };
    suspects.insertAdjacentHTML('beforebegin', `<datalist id="dl-kf-people">${UI.state.people.map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist>`);
    for (const s of k.suspects.length ? k.suspects : [{}]) suspect(s);

    // ───── збереження: саме, за мить після зміни ─────
    let dirty = false;
    let warn = '';
    let timer = 0;
    let saving = Promise.resolve(true);
    const payload = () => {
      const v = Object.fromEntries($$('[name]', card).map((el) => [el.name, el.value]));
      const [y, m, d] = v.openedAt.split('-').map(Number);
      return { ...v, id, openedAt: y ? Date.UTC(y, m - 1, d, 10) : k.openedAt, suspects: [...suspects.children].map((el) => ({ name: $('[data-n]', el).value, passport: $('[data-p]', el).value })) };
    };
    const flush = () => {
      clearTimeout(timer);
      saving = saving.then(async () => {
        if (!dirty) return true;
        dirty = false;
        const r = await UI.ask('saveKf', payload());
        if (!r.ok) { dirty = true; note.className = 'note warn'; note.textContent = r.error; return false; }
        warn = r.value.warn;
        return true;
      });
      return saving;
    };
    const reload = async () => {
      const r = await UI.ask('kf', { id });
      if (!r.ok || !root.isConnected) return;
      k = r.value;
      $('[data-no]', root).textContent = k.no;
      paint();
      status();
    };
    function changed() {
      dirty = true;
      clearTimeout(timer);
      timer = setTimeout(async () => { if (await flush()) reload(); }, 400);
    }
    const status = () => {
      const lost = k.items.some((x) => x.missing);
      const why = warn ? warn : !k.title ? 'Впишіть назву або суть справи.' : !k.items.length ? 'Додайте матеріали.' : lost ? 'Один із документів видалено з журналу: поверніть його з кошика або приберіть рядок.' : '';
      note.className = `note ${why ? 'warn' : 'ok'}`;
      note.textContent = why || (k.made ? `${k.made.at >= k.updatedAt ? 'Сформовано' : 'Є зміни після формування'} ${dt(k.made.at)}: аркушів ${k.made.pages}, ${size(k.made.bytes)}.` : 'Усе готово, можна формувати.');
    };
    card.addEventListener('input', changed);
    $('[data-add-suspect]', root).onclick = () => $('[data-n]', suspect()).focus();

    // ───── матеріали ─────
    const box = $('[data-items]', root);
    const act = async (name, arg) => {
      if (!(await flush())) return;
      if ((await UI.call(name, { id, ...arg })) === undefined) return;
      await reload();
      items();
    };
    const order = (list) => act('arrangeKf', { items: list.map(({ id: x, name }) => ({ id: x, name })) });
    function items() {
      const icon = { doc: 'book', image: 'badge', pdf: 'text' };
      box.innerHTML = `<div class="group"><h2>Матеріали${k.items.length ? ` · ${k.items.length}` : ''}</h2></div>
        <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:12px"><button class="btn" data-docs>${UI.icon('plus')}Документи з журналу</button><button class="btn" data-files>${UI.icon('plus')}Зображення або PDF</button></div>
        ${k.fresh.length ? `<div class="numwarn"><b>У справі є нові документи: ${k.fresh.length}.</b> <button class="btn sm" data-fresh>Додати</button></div>` : ''}
        ${k.items.length ? `<div class="list">${k.items.map((x, i) => `<div class="entry kfitem" data-i="${i}"><span class="n">${i + 1}</span><span class="ic">${UI.icon(icon[x.kind])}</span><span class="t">${x.kind === 'doc' ? `<b>${esc(x.title)}</b>` : `<input value="${esc(x.name)}" maxlength="200" aria-label="Підпис матеріалу">`}<small>${x.missing ? '<span class="chip bad">немає в журналі</span>' : x.kind === 'doc' ? `${esc(dt(x.at))}${x.annulled ? ' · анульовано' : ''}` : x.kind === 'pdf' ? `PDF, сторінок: ${esc(x.pages)}` : 'зображення'}</small></span><button class="btn sm ghost" data-up title="Вище" aria-label="Вище"${i ? '' : ' disabled'}>↑</button><button class="btn sm ghost" data-down title="Нижче" aria-label="Нижче"${i < k.items.length - 1 ? '' : ' disabled'}>↓</button><button class="btn sm ghost" data-del title="Прибрати" aria-label="Прибрати">${UI.icon('bin')}</button></div>`).join('')}</div>`
          : '<p class="small muted">Додайте документи з журналу. Скріншоти можна вставити просто з буфера: Ctrl+V.</p>'}`;
      $('[data-docs]', box).onclick = pickDocs;
      $('[data-files]', box).onclick = () => $('[data-file]', root).click();
      const f = $('[data-fresh]', box);
      if (f) f.onclick = () => UI.busy(f, () => act('addKfDocs', { docs: k.fresh }));
      const move = (from, to) => { const list = [...k.items]; list.splice(to, 0, ...list.splice(from, 1)); return order(list); };
      for (const el of $$('.kfitem', box)) {
        const i = Number(el.dataset.i);
        $('[data-up]', el).onclick = () => move(i, i - 1);
        $('[data-down]', el).onclick = () => move(i, i + 1);
        $('[data-del]', el).onclick = () => order(k.items.filter((_, j) => j !== i));
        const name = $('input', el);
        if (name) name.onchange = () => order(k.items.map((x, j) => (j === i ? { ...x, name: name.value } : x)));
      }
    }
    async function pickDocs() {
      const has = new Set(k.items.map((x) => x.doc));
      const list = UI.state.docs.filter((d) => !has.has(d.id));
      if (!list.length) { UI.toast(UI.state.docs.length ? 'Усі документи журналу вже в цьому кейс-файлі.' : 'У журналі ще немає документів.'); return; }
      const chosen = new Set();
      await UI.modal({
        title: 'Документи з журналу', ok: 'Додати', wide: true, html: '<input type="search" placeholder="Номер, назва або ім’я" aria-label="Пошук" style="margin-bottom:12px"><div data-list></div>',
        onOpen: (b) => {
          const draw = () => {
            const rows = list.filter((d) => UI.hasText($('input[type=search]', b).value, d.regNo, d.title, d.typeName, d.signerName));
            $('[data-list]', b).innerHTML = rows.slice(0, 100).map((d) => `<label class="check"><input type="checkbox" value="${esc(d.id)}"${chosen.has(d.id) ? ' checked' : ''}><span><b>${esc(d.regNo)}</b> ${esc(d.title || d.typeName)} <small class="muted">${esc(dt(d.publishedAt))}</small></span></label>`).join('') + (rows.length > 100 ? `<p class="small muted">Показано 100 із ${rows.length}: уточніть пошук.</p>` : '') || '<p class="muted">Нічого не знайдено.</p>';
          };
          $('input[type=search]', b).oninput = draw;
          $('[data-list]', b).onchange = (e) => { if (e.target.checked) chosen.add(e.target.value); else chosen.delete(e.target.value); };
          draw();
        },
        onOk: () => { if (!chosen.size) UI.toast('Позначте хоча б один документ.', { bad: true }); return chosen.size > 0; },
      }).then((ok) => ok && act('addKfDocs', { docs: [...chosen] }));
    }
    let adding = Promise.resolve();
    const addFiles = (files) => {
      adding = adding.then(async () => {
        for (const file of files) {
          try {
            const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
            if (!pdf && !PICTURE.includes(file.type)) throw new Error(`«${file.name}»: підходять зображення PNG, JPG, WEBP і PDF.`);
            if (file.size > (pdf ? 5.5e6 : 25e6)) throw new Error(`«${file.name}» завеликий: до ${pdf ? '5,5' : '25'} МБ.`);
            const src = await read(file);
            const data = pdf ? `data:application/pdf;base64,${src.slice(src.indexOf(',') + 1)}` : await shrink(src);
            await act('addKfFile', { name: file.name.replace(/\.[^.]+$/, ''), data });
          } catch (e) { UI.toast(e.message, { bad: true }); }
        }
      });
      return adding;
    };
    $('[data-file]', root).onchange = (e) => { const files = [...e.target.files]; e.target.value = ''; addFiles(files); };
    const paste = (e) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (!files.length || $('.veil')) return;
      e.preventDefault();
      addFiles(files.map((f) => (/^image\.\w+$/i.test(f.name) ? new File([f], `Скріншот ${dt(Date.now()).replace(/:/g, '-')}.png`, { type: f.type }) : f)));
    };
    window.addEventListener('paste', paste);
    current = { dirty: () => dirty, payload, flush, stop: () => { window.removeEventListener('paste', paste); } };

    $('[data-back]', root).onclick = () => UI.go('kfs');
    $('[data-make]', root).onclick = (e) => UI.busy(e.currentTarget, async () => {
      await adding;
      if (!(await flush())) { UI.toast(note.textContent, { bad: true }); return; }
      note.className = 'note';
      note.textContent = 'Складаю PDF: кожен документ малюється окремо, це може тривати до хвилини…';
      const r = await UI.call('makeKf', { id });
      await reload();
      if (!r) return;
      await UI.modal({
        title: `Кейс-файл ${k.no} готовий`, ok: 'Готово', cancel: '',
        html: `<p>Один PDF, аркушів: ${r.pages}, ${size(r.bytes)}. Збережено в папку з документами.</p>${r.bytes > 10e6 ? '<p class="small muted">Discord без Nitro приймає файли до 10 МБ, тож цей може не надіслатися.</p>' : ''}<div class="row" style="gap:8px;flex-wrap:wrap;margin-top:12px"><button type="button" class="btn" data-show>${UI.icon('folder')}Показати файл</button><button type="button" class="btn" data-view>${UI.icon('book')}Відкрити</button><button type="button" class="btn" data-copy>${UI.icon('copy')}Скопіювати для Discord</button></div>`,
        onOpen: (b) => {
          $('[data-show]', b).onclick = () => UI.call('reveal', { file: r.file });
          $('[data-view]', b).onclick = () => UI.call('openKf', { id });
          $('[data-copy]', b).onclick = async () => { if ((await UI.call('copyKf', { id })) !== undefined) UI.toast('Файл скопійовано: у каналі натисніть Ctrl+V.'); };
        },
      });
    });
    items();
    status();
    paint();
    document.fonts.ready.then(() => { if (desk.isConnected) paint(); });
    let width = desk.clientWidth;
    new ResizeObserver(() => requestAnimationFrame(() => { if (desk.isConnected && desk.clientWidth !== width) { width = desk.clientWidth; paint(); } })).observe(desk);
  };
})();
