/* Спільне для сторінок: виклики, вікна, сповіщення, зображення, дати */
(() => {
  const UI = (window.UI = { state: null });
  const esc = Paper.esc;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  Object.assign(UI, { esc, $, $$ });

  const ICON = {
    move: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3', clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2',
    like: 'M7 11v9H4v-9zM7 11l4-7a2 2 0 0 1 3 2.2L13 10h6a2 2 0 0 1 2 2.4l-1.4 6A2 2 0 0 1 17.6 20H7', star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z', share: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7', flag: 'M6 21V4M6 5h12l-3 4 3 4H6',
    send: 'M21 3L10 14M21 3l-7 18-4-7-7-4z', badge: 'M4 5h16v14H4zM9 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 16a3 3 0 0 1 6 0M14 9h4M14 13h3',
    plus: 'M12 5v14M5 12h14', book: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11', scale: 'M12 4v16M7 20h10M5 8h14M5 8l-3 6a3 3 0 0 0 6 0zM19 8l-3 6a3 3 0 0 0 6 0z',
    people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5a6.5 6.5 0 0 1 3.5 5.5', pen: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
    gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4.5v5M8 14.5v5', swap: 'M4 8h14l-4-4M20 16H6l4 4', save: 'M12 4v11M7 11l5 5 5-5M5 20h14', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', print: 'M7 9V4h10v5M7 17H4v-8h16v8h-3M7 14h10v6H7z',
    back: 'M14 6l-6 6 6 6', bin: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', stop: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM6 6l12 12', folder: 'M3 6h7l2 2h9v11H3z', check: 'M5 12.5l4.5 4.5L19 7.5', text: 'M5 6h14M5 12h14M5 18h9',
  };
  UI.icon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICON[k]}"/></svg>`;

  // ───────── виклики ─────────
  UI.ask = (name, arg) => window.femida.call(name, arg);
  /** Виконати дію; помилка — сповіщенням. Повертає результат або undefined. */
  UI.call = async (name, arg) => {
    const r = await UI.ask(name, arg);
    if (r.ok) return r.value;
    UI.toast(r.error, { bad: true });
    return undefined;
  };
  UI.refresh = async () => { UI.state = (await UI.call('state')) ?? UI.state; return UI.state; };
  /** Кнопка не спрацьовує двічі, поки дія триває. */
  UI.busy = async (btn, work) => {
    if (btn.disabled) return undefined;
    btn.disabled = true;
    try { return await work(); } finally { btn.disabled = false; }
  };

  // ───────── сповіщення й вікна ─────────
  UI.toast = (text, { bad = false, file = null, act = null } = {}) => {
    const el = document.createElement('div');
    el.className = `toast${bad ? ' bad' : ''}`;
    el.innerHTML = `<span>${esc(text)}</span>${file || act ? `<button class="btn sm">${esc(act?.label ?? 'Показати')}</button>` : ''}`;
    if (file) $('button', el).onclick = () => UI.call('reveal', { file });
    if (act) $('button', el).onclick = () => { el.remove(); act.run(); };
    const box = $('#toasts');
    box.append(el);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => el.remove(), bad || file || act ? 8000 : 3500);
  };

  /** Вікно: onOk(body) повертає false — лишити відкритим. Проміс — true, якщо підтверджено. */
  UI.modal = ({ title, html = '', ok = 'Зберегти', cancel = 'Скасувати', bad = false, wide = false, onOpen = null, onOk = null }) => new Promise((resolve) => {
    const veil = document.createElement('div');
    veil.className = 'veil';
    veil.innerHTML = `<form class="card box${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}</h2><div class="scroll">${html}</div>
      <div class="bot">${cancel ? `<button type="button" class="btn ghost" data-no>${esc(cancel)}</button>` : ''}<button class="btn ${bad ? 'bad' : 'pri'}" data-ok>${esc(ok)}</button></div></form>`;
    const back = document.activeElement;
    const close = (v) => { veil.remove(); document.removeEventListener('keydown', key, true); back?.focus?.(); resolve(v); };
    const key = (e) => {
      if (veil !== $('#modal').lastElementChild) return;
      if (e.key === 'Escape') { e.stopPropagation(); close(false); }
      if (e.key !== 'Tab') return;
      const all = $$('button, input, select, textarea', veil).filter((x) => !x.disabled && x.offsetParent);
      const edge = e.shiftKey ? all[0] : all.at(-1);
      if (document.activeElement === edge) { e.preventDefault(); (e.shiftKey ? all.at(-1) : all[0]).focus(); }
    };
    $('#modal').append(veil);
    document.addEventListener('keydown', key, true);
    const body = $('.scroll', veil);
    $('[data-no]', veil)?.addEventListener('click', () => close(false));
    $('form', veil).onsubmit = (e) => {
      e.preventDefault();
      UI.busy($('[data-ok]', veil), async () => { if (!onOk || (await onOk(body)) !== false) close(true); });
    };
    onOpen?.(body, close);
    (body.querySelector('input:not([type="file"]), select, textarea') ?? $('[data-ok]', veil)).focus();
  });
  UI.confirm = (title, text, ok, bad = false) => UI.modal({ title, html: `<p>${esc(text)}</p>`, ok, bad });

  // ───────── дати (за Києвом) ─────────
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  /** Мітка часу → значення поля datetime-local. */
  UI.localTime = (t) => {
    if (typeof t !== 'number') return t || '';
    const p = Object.fromEntries(parts.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  };
  UI.opts = (list, value, empty = null) => `${empty === null ? '' : `<option value="">${esc(empty)}</option>`}${list.map(([v, l]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(l)}</option>`).join('')}`;
  UI.posTitle = (p) => {
    if (p.position === 'other') return p.title;
    const base = UI.state.meta.positions.find((x) => x.k === p.position)?.title ?? '';
    const m = p.position === 'dep_min' && UI.state.meta.ministries.find((x) => x.k === p.ministry);
    return m ? `${base} (${m.nick})` : base;
  };

  // ───────── зображення ─────────
  UI.pickImage = () => new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
    input.oncancel = () => resolve(null);
    input.onchange = () => {
      const file = input.files[0];
      if (!file) { resolve(null); return; }
      if (file.size > 25e6) { UI.toast('Зображення завелике: до 25 МБ.', { bad: true }); resolve(null); return; }
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => { UI.toast('Не вдалося прочитати файл.', { bad: true }); resolve(null); };
      r.readAsDataURL(file);
    };
    input.click();
  });

  /** Печатка чи штамп: до 700 px; біле тло (якщо просили) стає прозорим, кольори лишаються. Порожні краї обрізаються. */
  UI.stampImage = (src, clear) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('Не вдалося відкрити зображення. Підходять PNG, JPG або WEBP.'));
    img.onload = () => {
      const k = Math.min(1, 1400 / Math.max(img.width, img.height));
      const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(img.width * k)), height: Math.max(1, Math.round(img.height * k)) });
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(img, 0, 0, c.width, c.height);
      const d = x.getImageData(0, 0, c.width, c.height);
      const p = d.data;
      let [x0, y0, x1, y1] = [c.width, c.height, -1, -1];
      for (let i = 0; i < p.length; i += 4) {
        if (clear) p[i + 3] *= Math.max(0, Math.min(1, (238 - Math.min(p[i], p[i + 1], p[i + 2])) / 60));
        if (p[i + 3] <= 16) continue;
        const px = (i / 4) % c.width;
        const py = Math.floor(i / 4 / c.width);
        x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
      }
      if (x1 < 0) { reject(new Error('Зображення порожнє: на ньому лише світле тло.')); return; }
      x.putImageData(d, 0, 0);
      const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
      const q = Math.min(1, 700 / Math.max(w, h));
      const o = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w * q)), height: Math.max(1, Math.round(h * q)) });
      const ox = o.getContext('2d');
      ox.imageSmoothingQuality = 'high';
      ox.drawImage(c, x0, y0, w, h, 0, 0, o.width, o.height);
      resolve(o.toDataURL('image/png'));
    };
    img.src = src;
  });

  /** Намалювати підпис мишею чи пером. Повертає зображення або null. */
  UI.drawSignature = async () => {
    let out = null;
    let drawn = false;
    await UI.modal({
      title: 'Намалюйте підпис', wide: true, ok: 'Готово', html: '<canvas class="pad" width="1400" height="440"></canvas><p class="small muted" style="margin-top:10px">Ведіть мишею або пером. <button type="button" class="btn sm ghost" data-clear>Очистити</button></p>',
      onOpen: (b) => {
        const c = $('canvas', b);
        const x = c.getContext('2d');
        Object.assign(x, { lineWidth: 9, lineCap: 'round', lineJoin: 'round', strokeStyle: '#1c2f6b' });
        let last = null;
        const at = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
        c.onpointerdown = (e) => { c.setPointerCapture(e.pointerId); last = at(e); };
        c.onpointermove = (e) => {
          if (!last) return;
          const p = at(e);
          x.beginPath(); x.moveTo(...last); x.lineTo(...p); x.stroke();
          last = p; drawn = true;
        };
        c.onpointerup = c.onpointercancel = () => { last = null; };
        $('[data-clear]', b).onclick = () => { x.clearRect(0, 0, c.width, c.height); drawn = false; };
      },
      onOk: (b) => {
        if (!drawn) { UI.toast('Спершу намалюйте підпис.', { bad: true }); return false; }
        out = $('canvas', b).toDataURL('image/png');
        return true;
      },
    });
    return out;
  };
})();
