/* Редактор аркуша: виділення, перетягування з напрямними, розміри, шрифт, вирівнювання, скасування */
(() => {
  const { esc, $, $$ } = UI;
  const { W } = Paper;
  const H = W * 297 / 210;
  const MM = W / 210;
  const SNAP = 6;
  const GRID = 5 * MM;
  const round = (v) => Math.round(v * 100) / 100;
  const PATH = {
    undo: 'M9 7L4 12l5 5M4 12h10a6 6 0 0 1 6 6', redo: 'M15 7l5 5-5 5M20 12H10a6 6 0 0 0-6 6', left: 'M4 4v16M8 8h12M8 15h7', hc: 'M12 3v18M5 8h14M8 15h8', right: 'M20 4v16M4 8h12M9 15h7',
    top: 'M4 4h16M8 8v12M15 8v7', vc: 'M3 12h18M8 5v14M15 8v8', bottom: 'M4 20h16M8 4v12M15 9v7', tl: 'M4 6h16M4 11h10M4 16h16M4 21h8', tc: 'M4 6h16M7 11h10M4 16h16M8 21h8', tr: 'M4 6h16M10 11h10M4 16h16M12 21h8', tj: 'M4 6h16M4 11h16M4 16h16M4 21h16',
    grid: 'M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16', wide: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', reset: 'M5 12a7 7 0 1 0 2-5L4 10M4 4v6h6', bin: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  };
  const svg = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${PATH[k]}"/></svg>`;

  /**
   * host: { layout(): об’єкт або null, setLayout(x), stamp(i): рядок { page, x, y, w }, paint(), changed(), wide?(), template?(layout) }
   * Повертає { refresh, busy } — host викликає refresh після кожного малювання.
   */
  UI.arranger = (desk, bar, host) => {
    let picked = [];
    let drag = null;
    let editing = false;
    let grid = false;
    const past = [];
    const future = [];

    // ───────── дані ─────────
    const data = () => { const l = host.layout() ?? {}; return { items: { ...l.items }, extra: [...(l.extra ?? [])], add: l.add ?? 0 }; };
    const isStamp = (k) => /^s\d+$/.test(k);
    const snapshot = () => JSON.stringify({ layout: host.layout() ?? null, stamps: host.stamps() });
    const remember = (s = snapshot()) => { if (past.at(-1) !== s) past.push(s); if (past.length > 100) past.shift(); future.length = 0; };
    const restore = (from, to) => {
      if (!from.length) return;
      to.push(snapshot());
      const s = JSON.parse(from.pop());
      host.setLayout(s.layout);
      s.stamps.forEach((x, i) => { if (host.stamp(i)?.id === x.id) host.setStamp(i, x); });
      commit();
    };
    const commit = () => { host.paint(); host.changed(); };
    const get = (k) => {
      if (isStamp(k)) return host.stamp(Number(k.slice(1))) ?? {};
      const l = data();
      return l.extra.find((x) => x.id === k) ?? l.items[k] ?? {};
    };
    const put = (k, patch) => {
      if (isStamp(k)) { host.setStamp(Number(k.slice(1)), patch); return; }
      const l = data();
      const i = l.extra.findIndex((x) => x.id === k);
      if (i >= 0) l.extra[i] = { ...l.extra[i], ...patch };
      else {
        l.items[k] = { ...l.items[k], ...patch };
        // За початковим текстом абзац упізнається, навіть коли перед ним з’явиться новий
        if (/^p\d+$/.test(k) && l.items[k].was === undefined && !find(`${k}~1`) && find(k)) l.items[k].was = Paper.readText(find(k));
      }
      host.setLayout(l);
    };
    // Оформлення поділеного абзацу — спільне для обох частин, місце — окреме
    const base = (k) => k.split('~')[0];

    // ───────── геометрія (px аркуша) ─────────
    const sheets = () => $$('article.sheet', desk);
    const find = (k) => $$('[data-b]', desk).find((el) => el.dataset.b === k);
    const rect = (el) => {
      const sheet = el.closest('article.sheet');
      const p = sheet.getBoundingClientRect();
      const z = p.width / W;
      const r = el.getBoundingClientRect();
      return { page: sheets().indexOf(sheet), z, x: (r.left - p.left) / z, y: (r.top - p.top) / z, w: r.width / z, h: r.height / z };
    };
    const isText = (k) => !Paper.PICTURE.test(base(k)) && !find(k)?.matches('img, .img');
    const limits = (r) => ({ ...r, x: Math.min(W - 12, Math.max(12 - r.w, r.x)), y: Math.min(H - 12, Math.max(12 - r.h, r.y)) });

    /** Нове місце елемента: p — { page, x, y } на аркуші, s — де він був і що тоді було записано. */
    const place = (s, p) => {
      if (isStamp(s.k)) put(s.k, { page: p.page, x: round((p.x / W) * 100), y: round((p.y / H) * 100) });
      else if (s.was.id) put(s.k, { page: p.page, x: round(s.was.x + p.x - s.x), y: round(s.was.y + p.y - s.y) });
      else put(s.k, { dx: round((s.was.dx ?? 0) + p.x - s.x), dy: round((s.was.dy ?? 0) + p.y - s.y), dp: (s.was.dp ?? 0) + p.page - s.page });
    };
    const start = (k) => { const el = find(k); return el && { k, ...rect(el), was: { ...get(k) } }; };

    // ───────── малювання виділення й напрямних ─────────
    let lines = [];
    const layer = () => {
      let el = $('.over', desk);
      if (!el) { el = Object.assign(document.createElement('div'), { className: 'over' }); desk.append(el); }
      return el;
    };
    const overlay = (frame = null) => {
      const o = layer();
      const d = desk.getBoundingClientRect();
      const at = (r) => `left:${r.left - d.left + desk.scrollLeft}px;top:${r.top - d.top + desk.scrollTop}px;width:${r.width}px;height:${r.height}px`;
      const pages = sheets().map((s) => s.getBoundingClientRect());
      const boxes = picked.map(find).filter(Boolean);
      o.innerHTML = `${grid ? pages.map((p) => `<i class="grid" style="${at(p)};background-size:${GRID * p.width / W}px ${GRID * p.width / W}px"></i>`).join('') : ''}
        ${boxes.map((el) => `<i class="sel" style="${at(el.getBoundingClientRect())}">${boxes.length === 1 && !editing && el.dataset.b !== 'foot' ? '<b data-size title="Змінити розмір"></b>' : ''}</i>`).join('')}
        ${lines.map((l) => { const p = pages[l.page]; const z = p.width / W; return `<i class="line${l.mid ? ' mid' : ''}" style="${at(l.x === undefined ? { left: p.left, top: p.top + l.y * z, width: p.width, height: 0 } : { left: p.left + l.x * z, top: p.top, width: 0, height: p.height })}"></i>`; }).join('')}
        ${frame ? `<i class="frame" style="${at(frame)}"></i>` : ''}${drag?.tip && boxes[0] ? `<i class="tip" style="${at({ ...boxes[0].getBoundingClientRect().toJSON(), left: boxes[0].getBoundingClientRect().left, top: boxes[0].getBoundingClientRect().top - 26, width: 170, height: 20 })}">${esc(drag.tip)}</i>` : ''}`;
    };
    const tools = () => {
      const one = picked[0];
      const el = one && find(one);
      const text = el && picked.every(isText);
      const css = el && getComputedStyle(Paper.textBox(el));
      const r = el && rect(el);
      const hidden = Object.values(data().items).some((x) => x.hide);
      const b = (act, inner, title, on = false, off = false) => `<button type="button" class="tb${on ? ' on' : ''}" data-do="${act}" title="${title}" aria-label="${title}"${off ? ' disabled' : ''}>${inner}</button>`;
      bar.innerHTML = `${b('undo', svg('undo'), 'Скасувати (Ctrl+Z)', false, !past.length)}${b('redo', svg('redo'), 'Повернути (Ctrl+Y)', false, !future.length)}<s></s>
        ${b('text', '+ Текст', 'Додати напис')}${b('sheet', '+ Аркуш', 'Додати порожній аркуш')}${data().add ? b('unsheet', '− Аркуш', 'Прибрати доданий аркуш') : ''}${b('all', 'Виділити все', 'Виділити все на аркуші (Ctrl+A)')}${b('grid', svg('grid'), 'Сітка 5 мм', grid)}${host.wide ? b('wide', svg('wide'), 'Аркуш на все вікно') : ''}
        ${hidden ? b('show', 'Показати приховане', 'Повернути приховані елементи') : ''}${host.layout() ? b('clear', svg('reset'), 'Повернути стандартний вигляд бланка') : ''}${host.template ? b('template', 'Зразок', 'Запам’ятати це розташування для нових документів цього виду') : ''}
        ${el ? `<span class="brk"></span>${text ? `${b('small', 'A−', 'Менший шрифт')}<span class="val">${Math.round(parseFloat(css.fontSize) * 7.5) / 10} пт</span>${b('big', 'A+', 'Більший шрифт')}${b('bold', '<b>Ж</b>', 'Жирний', Number(css.fontWeight) > 500)}${b('italic', '<em>К</em>', 'Курсив', css.fontStyle === 'italic')}
          ${['left', 'center', 'right', 'justify'].map((a, i) => b(`ta-${a}`, svg(['tl', 'tc', 'tr', 'tj'][i]), ['Текст ліворуч', 'Текст по центру', 'Текст праворуч', 'Текст по ширині'][i], css.textAlign === a)).join('')}<input type="color" data-color title="Колір" aria-label="Колір" value="#${(css.color.match(/\d+/g) ?? [0, 0, 0]).slice(0, 3).map((v) => Number(v).toString(16).padStart(2, '0')).join('')}"><s></s>` : ''}
          ${[['left', 'За лівим краєм'], ['hc', 'По центру по горизонталі'], ['right', 'За правим краєм'], ['top', 'За верхнім краєм'], ['vc', 'По центру по вертикалі'], ['bottom', 'За нижнім краєм']].map(([a, t]) => b(`al-${a}`, svg(a), `${t} ${picked.length > 1 ? 'виділеного' : 'аркуша'}`)).join('')}<s></s>
          ${picked.length === 1 ? `<label class="mm">X<input type="number" step="0.5" data-mm="x" value="${(r.x / MM).toFixed(1)}"></label><label class="mm">Y<input type="number" step="0.5" data-mm="y" value="${(r.y / MM).toFixed(1)}"></label><span class="val">мм</span>` : `<span class="val">Виділено: ${picked.length}</span>`}
          ${b('reset', svg('reset'), 'Повернути елемент на місце')}${b('del', svg('bin'), 'Прибрати з аркуша (Delete)')}` : '<span class="tip2">Натисніть на будь-що на бланку й перетягніть. Подвійне натискання змінює текст.</span>'}`;
      for (const x of $$('[data-do]', bar)) x.onclick = () => act(x.dataset.do);
      for (const x of $$('[data-mm]', bar)) x.onchange = () => {
        const s = start(one);
        if (!s || !Number.isFinite(x.valueAsNumber)) return;
        remember();
        place(s, limits({ ...s, [x.dataset.mm]: x.valueAsNumber * MM }));
        commit();
      };
      const color = $('[data-color]', bar);
      if (color) color.onchange = () => { remember(); for (const k of picked) put(base(k), { color: color.value }); commit(); };
    };
    const refresh = () => {
      if (editing) return;
      picked = picked.filter(find);
      overlay();
      tools();
    };

    // ───────── дії ─────────
    const align = (how) => {
      const list = picked.map(start).filter(Boolean);
      if (!list.length) return;
      const one = list.length === 1;
      const x0 = one ? 0 : Math.min(...list.map((s) => s.x));
      const x1 = one ? W : Math.max(...list.map((s) => s.x + s.w));
      const y0 = one ? 0 : Math.min(...list.map((s) => s.y));
      const y1 = one ? H : Math.max(...list.map((s) => s.y + s.h));
      // Текст на всю ширину «стоїть» по центру лише своїм блоком, тож вирівнюється блок
      const to = { left: (s) => ({ x: x0 }), right: (s) => ({ x: x1 - s.w }), hc: (s) => ({ x: (x0 + x1 - s.w) / 2 }), top: () => ({ y: y0 }), bottom: (s) => ({ y: y1 - s.h }), vc: (s) => ({ y: (y0 + y1 - s.h) / 2 }) }[how];
      remember();
      for (const s of list) place(s, { page: s.page, x: s.x, y: s.y, ...to(s) });
      commit();
    };
    const restyle = (fn) => { remember(); for (const k of new Set(picked.map(base))) { const el = find(k); if (el && isText(k)) put(k, fn(getComputedStyle(Paper.textBox(el)), k)); } commit(); };
    const remove = () => {
      remember();
      const stamps = picked.filter(isStamp).map((k) => Number(k.slice(1))).sort((a, b) => b - a);
      for (const k of picked.filter((x) => !isStamp(x))) {
        const l = data();
        if (l.extra.some((x) => x.id === k)) host.setLayout({ ...l, extra: l.extra.filter((x) => x.id !== k) });
        else put(base(k), { hide: true });
      }
      picked = [];
      if (stamps.length && host.dropStamp) { past.length = 0; for (const i of stamps) host.dropStamp(i); } else if (stamps.length) UI.toast('Штамп на підписаному документі можна лише пересунути.', { bad: true });
      commit();
    };
    const onPage = () => {
      const mid = desk.getBoundingClientRect().top + desk.clientHeight / 2;
      return Math.max(0, sheets().findIndex((s) => s.getBoundingClientRect().bottom > mid));
    };
    const acts = {
      undo: () => restore(past, future), redo: () => restore(future, past), bold: () => restyle((c) => ({ bold: Number(c.fontWeight) <= 500 })), italic: () => restyle((c) => ({ italic: c.fontStyle !== 'italic' })),
      small: () => restyle((c) => ({ size: Math.max(6, Math.round(parseFloat(c.fontSize) * 7.5 - 5) / 7.5) })), big: () => restyle((c) => ({ size: Math.min(120, Math.round(parseFloat(c.fontSize) * 7.5 + 5) / 7.5) })),
      del: remove, all: () => { const n = onPage(); picked = $$('[data-b]', sheets()[n]).map((el) => el.dataset.b).filter((k) => k !== 'foot'); refresh(); },
      grid: () => { grid = !grid; refresh(); }, wide: () => host.wide(),
      text: () => {
        remember();
        const l = data();
        const id = `x${Date.now().toString(36)}${l.extra.length}`;
        const page = onPage();
        host.setLayout({ ...l, extra: [...l.extra, { id, page, x: 297, y: 480, w: 200, size: 16, text: 'Новий напис' }] });
        picked = [id];
        commit();
        edit(find(id));
      },
      sheet: () => { remember(); const l = data(); host.setLayout({ ...l, add: l.add + 1 }); commit(); desk.scrollTop = desk.scrollHeight; },
      unsheet: () => { remember(); const l = data(); host.setLayout({ ...l, add: l.add - 1 }); commit(); },
      show: () => { remember(); const l = data(); for (const k of Object.keys(l.items)) if (l.items[k].hide) l.items[k] = { ...l.items[k], hide: false }; host.setLayout(l); commit(); },
      reset: () => {
        remember();
        const l = data();
        for (const k of picked) { delete l.items[k]; delete l.items[base(k)]; }
        host.setLayout(l);
        commit();
      },
      clear: async () => {
        if (!(await UI.confirm('Повернути стандартний вигляд?', 'Усі переміщення, написи й зміни шрифту на цьому документі зникнуть. Штампи лишаться.', 'Повернути'))) return;
        remember();
        picked = [];
        host.setLayout(null);
        commit();
      },
      template: () => host.template(host.layout()),
    };
    const act = (name) => {
      if (name.startsWith('al-')) align(name.slice(3));
      else if (name.startsWith('ta-')) restyle(() => ({ align: name.slice(3) }));
      else acts[name]();
    };

    // ───────── зміна тексту на місці ─────────
    const save = (el, text, was) => {
      const k = base(el.dataset.b);
      if (text === was) { host.paint(); return; }
      remember();
      const old = get(k);
      if (!text && old.id) { const l = data(); host.setLayout({ ...l, extra: l.extra.filter((x) => x.id !== k) }); } else if (!text) put(k, { hide: true });
      else put(k, old.id ? { text } : { text, was: old.text !== undefined && old.text === was ? old.was : was });
      commit();
    };
    async function edit(el) {
      if (!el || editing || !isText(el.dataset.b)) return;
      const k = el.dataset.b;
      if (k === 'no') { UI.toast('Номер змінюється в полі «Реєстраційний номер» або кнопкою «Змінити номер».'); return; }
      if (k === 'foot') { UI.toast('Нижній рядок змінюється в налаштуваннях: «Бланк».'); return; }
      const parts = $$('[data-b]', desk).filter((x) => base(x.dataset.b) === base(k));
      if (parts.length > 1) {
        // Абзац поділено між аркушами — змінюється цілим
        const was = parts.map(Paper.readText).join(' ').replace(/\*\* \*\*/g, ' ');
        let out = null;
        if (await UI.modal({ title: 'Текст абзацу', wide: true, ok: 'Готово', html: `<textarea rows="12">${esc(was)}</textarea>`, onOk: (b) => { out = $('textarea', b).value.trim(); return true; } })) save(el, out, was);
        return;
      }
      const box = Paper.textBox(el);
      const was = Paper.readText(el);
      editing = true;
      overlay();
      box.contentEditable = 'true';
      box.focus();
      getSelection().selectAllChildren(box);
      box.onpaste = (e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); };
      box.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Escape') { box.dataset.cancel = '1'; box.blur(); } };
      box.onblur = () => {
        editing = false;
        box.contentEditable = 'false';
        save(el, box.dataset.cancel ? was : Paper.readText(el), was);
      };
    }
    desk.addEventListener('dblclick', (e) => edit(e.target.closest?.('[data-b]')));

    // ───────── миша ─────────
    const guides = (moving, page) => {
      const m = desk.querySelector('.sheet.ogp') ? 62 : 78;
      const xs = [[W / 2, true], [m], [W - m], [0], [W]];
      const ys = [[H / 2, true], [m], [H - m], [0], [H]];
      for (const el of $$('[data-b]', sheets()[page])) {
        if (moving.includes(el.dataset.b)) continue;
        const r = rect(el);
        if (!r.w || !r.h) continue;
        xs.push([r.x], [r.x + r.w / 2], [r.x + r.w]);
        ys.push([r.y], [r.y + r.h / 2], [r.y + r.h]);
      }
      return { xs, ys };
    };
    /** Найближча напрямна для країв і середини: [зсув, лінія]. */
    const pull = (from, size, marks, reach) => {
      let best = null;
      // Середина аркуша важливіша за краї сусідів
      for (const [v, mid] of marks) if (mid && Math.abs(v - from - size / 2) < reach) return [v - from - size / 2, v, true];
      for (const at of [size / 2, 0, size]) for (const [v, mid] of marks) { const d = v - from - at; if (Math.abs(d) < reach && (!best || Math.abs(d) < Math.abs(best[0]) - 0.01)) best = [d, v, mid]; }
      if (!best && grid) { const d = Math.round(from / GRID) * GRID - from; best = [d, null]; }
      return best;
    };

    const move = (e) => {
      if (!drag.on && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3) return;
      if (!drag.on) { remember(drag.before); drag.on = true; }
      const pages = sheets().map((s) => s.getBoundingClientRect());
      const under = pages.findIndex((p) => e.clientY >= p.top && e.clientY <= p.bottom);
      const page = under < 0 ? Math.min(drag.page, pages.length - 1) : under;
      const z = pages[page].width / W;
      const lead = drag.list[0];
      // Куди потрапив би перший елемент без напрямних; решта рухається разом із ним
      let x = (e.clientX - lead.grab[0] - pages[page].left) / z;
      let y = (e.clientY - lead.grab[1] - pages[page].top) / z;
      const bx = Math.min(...drag.list.map((s) => s.x - lead.x));
      const by = Math.min(...drag.list.map((s) => s.y - lead.y));
      const bw = Math.max(...drag.list.map((s) => s.x - lead.x + s.w)) - bx;
      const bh = Math.max(...drag.list.map((s) => s.y - lead.y + s.h)) - by;
      if (e.shiftKey && page === lead.page) { if (Math.abs(x - lead.x) > Math.abs(y - lead.y)) y = lead.y; else x = lead.x; }
      if (page !== drag.marksPage) { drag.marks = guides(drag.list.map((s) => s.k), page); drag.marksPage = page; }
      lines = [];
      if (!e.altKey) {
        const gx = pull(x + bx, bw, drag.marks.xs, SNAP / z);
        const gy = pull(y + by, bh, drag.marks.ys, SNAP / z);
        if (gx) { x += gx[0]; if (gx[1] !== null) lines.push({ page, x: gx[1], mid: gx[2] }); }
        if (gy) { y += gy[0]; if (gy[1] !== null) lines.push({ page, y: gy[1], mid: gy[2] }); }
      }
      const jump = page !== drag.page;
      drag.page = page;
      drag.tip = `X ${((x + bx) / MM).toFixed(1)} · Y ${((y + by) / MM).toFixed(1)} мм`;
      for (const s of drag.list) {
        const p = limits({ ...s, page, x: x + s.x - lead.x, y: y + s.y - lead.y });
        place(s, p);
        const el = !jump && find(s.k);
        if (!el) continue;
        // У межах аркуша рухається сам елемент — без перемальовування бланка
        if (isStamp(s.k) || s.was.id) Object.assign(el.style, { left: `${isStamp(s.k) ? p.x : s.was.x + p.x - s.x}px`, top: `${isStamp(s.k) ? p.y : s.was.y + p.y - s.y}px` });
        else if (el.style.position === 'absolute' && el.parentElement.matches('article')) { drag.redraw = true; } else el.style.translate = `${(s.was.dx ?? 0) + p.x - s.x}px ${(s.was.dy ?? 0) + p.y - s.y}px`;
      }
      if (jump || drag.redraw) { host.paint(); drag.marksPage = null; drag.redraw = false; } else overlay();
    };

    const resize = (e) => {
      const s = drag.list[0];
      const w = Math.max(8, (e.clientX - drag.x) / s.z + s.w);
      if (!drag.on) { remember(drag.before); drag.on = true; }
      if (isStamp(s.k)) put(s.k, { w: round(Math.min(95, Math.max(2, (w / W) * 100))) });
      else if (isText(s.k)) put(base(s.k), { w: round(Math.max(20, Math.min(W, w))) });
      else put(s.k, { s: round(Math.min(8, Math.max(0.1, ((s.was.s ?? 1) * w) / s.w))) });
      drag.tip = `Ширина ${(w / MM).toFixed(1)} мм`;
      host.paint();
    };

    desk.addEventListener('pointerdown', (e) => {
      if (e.button || editing || e.target.closest('[contenteditable=true]')) return;
      const r = desk.getBoundingClientRect();
      if (e.clientX > r.left + desk.clientWidth) return;
      const size = e.target.closest('[data-size]');
      const el = size ? find(picked[0]) : e.target.closest('[data-b]');
      const k = el?.dataset.b;
      desk.focus({ preventScroll: true });
      e.preventDefault();
      const add = e.shiftKey || e.ctrlKey;
      if (!el) {
        if (!add) picked = [];
        refresh();
        drag = { x: e.clientX, y: e.clientY, frame: true, keep: [...picked] };
      } else {
        if (!size) {
          if (add) picked = picked.includes(k) ? picked.filter((x) => x !== k) : [...picked, k];
          else if (!picked.includes(k)) picked = [k];
          refresh();
          if (!picked.includes(k)) return;
        }
        const list = [k, ...picked.filter((x) => x !== k)].map(start).filter(Boolean);
        for (const s of list) { const b = find(s.k).getBoundingClientRect(); s.grab = [e.clientX - b.left, e.clientY - b.top]; }
        drag = { x: e.clientX, y: e.clientY, list, page: list[0].page, size: Boolean(size), before: snapshot(), on: false };
      }
      const go = (m) => {
        if (drag.frame) {
          const f = { left: Math.min(drag.x, m.clientX), top: Math.min(drag.y, m.clientY), width: Math.abs(m.clientX - drag.x), height: Math.abs(m.clientY - drag.y) };
          const hit = $$('[data-b]', desk).filter((x) => { const b = x.getBoundingClientRect(); return x.dataset.b !== 'foot' && b.width && b.left < f.left + f.width && b.right > f.left && b.top < f.top + f.height && b.bottom > f.top; }).map((x) => x.dataset.b);
          picked = [...new Set([...drag.keep, ...(f.width > 3 || f.height > 3 ? hit : [])])];
          overlay(f);
        } else if (drag.size) resize(m); else move(m);
      };
      const stop = () => {
        for (const t of ['pointermove', 'pointerup', 'pointercancel']) window.removeEventListener(t, t === 'pointermove' ? go : stop);
        const done = drag?.on;
        drag = null;
        lines = [];
        if (done) commit(); else refresh();
      };
      window.addEventListener('pointermove', go);
      window.addEventListener('pointerup', stop);
      window.addEventListener('pointercancel', stop);
    });

    // ───────── клавіатура ─────────
    desk.tabIndex = 0;
    desk.addEventListener('keydown', (e) => {
      if (editing) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (ctrl && e.code === 'KeyZ') act(e.shiftKey ? 'redo' : 'undo');
      else if (ctrl && e.code === 'KeyY') act('redo');
      else if (ctrl && e.code === 'KeyA') act('all');
      else if (!picked.length) return;
      else if (['Delete', 'Backspace'].includes(e.key)) remove();
      else if (e.key === 'Escape') { picked = []; refresh(); } else if (e.key === 'Enter' && picked.length === 1) edit(find(picked[0]));
      else if (step) {
        const n = e.shiftKey ? 10 : 1;
        remember();
        for (const s of picked.map(start).filter(Boolean)) place(s, limits({ ...s, x: s.x + step[0] * n, y: s.y + step[1] * n }));
        commit();
      } else return;
      e.preventDefault();
    });

    return { refresh, busy: () => Boolean(drag) || editing };
  };
})();
