/* Ручне розташування на бланку: позначає елементи й застосовує зміни. Спільне для перегляду, PNG і PDF */
(() => {
  const W = 794;
  const $$ = (s, r) => [...r.querySelectorAll(s)];
  const NAMED = ['arms', 'oarms', 'org1', 'org2', 'org3', 'oorg', 'rule2', 'kind', 'okind', 'kind2', 'ttl', 'ottl', 'oforce', 'pos', 'nm', 'hand', 'ohand', 'line', 'cap', 'seal', 'oseal', 'foot'];
  const ALIAS = { oarms: 'arms', oorg: 'org1', okind: 'kind', ottl: 'ttl', ohand: 'hand', oseal: 'seal' };
  const PICTURE = /^(arms|seal|line|rule2|s\d+)$/;

  /** Текст елемента з розміткою **жирний**; рядки — через перенос. */
  const read = (el) => {
    const walk = (n) => {
      if (n.nodeType === Node.TEXT_NODE) return n.data.replace(/[ \n]/g, ' ');
      if (n.nodeName === 'BR') return '\n';
      const s = [...n.childNodes].map(walk).join('');
      if (['B', 'STRONG'].includes(n.nodeName) && s.trim()) return `**${s}**`;
      return ['DIV', 'P'].includes(n.nodeName) && n !== el ? `\n${s}` : s;
    };
    return walk(el).replace(/\*\*\*\*/g, '').trim();
  };
  // У пункті «- текст» змінюється лише текст, риска лишається
  const body = (el) => (el.matches('p.dash') && el.children.length > 1 ? el.lastElementChild : el);
  const write = (el, text) => {
    const t = body(el);
    if (el.matches('p.dir') && /:$/.test(text)) {
      const w = Array.from(text.slice(0, -1));
      const span = Object.assign(document.createElement('span'), { textContent: w.slice(0, -1).join('') });
      t.replaceChildren(span, `${w.at(-1) ?? ''}:`);
      return;
    }
    t.innerHTML = Paper.rich(text).replace(/\n/g, '<br>');
  };

  const style = (el, x) => {
    const css = el.style;
    if (x.hide) { css.display = 'none'; return; }
    if (x.size) { css.fontSize = `${x.size}px`; css.lineHeight = '1.3'; }
    if (x.w) { css.width = `${x.w}px`; css.maxWidth = 'none'; css.boxSizing = 'border-box'; }
    if (x.align) { css.textAlign = x.align; css.justifyContent = { left: 'flex-start', center: 'center', right: 'flex-end' }[x.align] ?? ''; for (const c of el.matches('p.dash') ? el.children : []) c.style.textAlign = x.align; }
    if (x.bold !== undefined) css.fontWeight = x.bold ? '700' : '400';
    if (x.italic !== undefined) css.fontStyle = x.italic ? 'italic' : 'normal';
    if (x.color) css.color = x.color;
    // Рядкові елементи (ім’я під посадою) інакше не зсуваються
    if ((x.w || x.dx || x.dy || x.s) && ['B', 'SPAN'].includes(el.nodeName) && !el.matches('.sealc, .ohand')) css.display = 'inline-block';
  };

  /** Ключі елементів — до розбивки на аркуші. */
  const mark = (root) => {
    const sheet = root.querySelector('article.sheet');
    if (!sheet) return;
    for (const c of NAMED) for (const el of $$(`.${c}`, sheet)) el.dataset.b = ALIAS[c] ?? c;
    const set = (sel, keys) => { const list = $$(sel, sheet); keys.forEach((k, i) => { if (list[i]) list[i].dataset.b = k; }); };
    set('.meta > *', ['no', 'date', 'cls', 'city']);
    set('.ometa > *', ['date', 'city', 'no']);
    set('.osign .who > *', ['pos', 'nm']);
    $$('.txt > p', sheet).forEach((p, i) => { p.dataset.b = `p${i}`; });
  };

  const same = (p, x) => read(body(p)) === x.was;
  /** Форма додала чи прибрала абзац — ручні зміни переходять за своїм абзацом, а не лишаються на номері. */
  const follow = (root, items) => {
    const list = $$('.txt > p', root);
    const moves = Object.entries(items).filter(([k, x]) => /^p\d+$/.test(k) && x.was && !(list[k.slice(1)] && same(list[k.slice(1)], x)))
      .map(([k, x]) => [k, x, list.filter((p) => same(p, x))]).filter(([, , to]) => to.length === 1);
    for (const [k] of moves) delete items[k];
    for (const [, x, [p]] of moves) items[p.dataset.b] = { ...items[p.dataset.b], ...x };
  };

  const before = (root, items) => {
    follow(root, items);
    for (const el of $$('[data-b]', root)) {
      const x = items[el.dataset.b];
      if (!x) continue;
      // Текст змінено вручну, а форма згодом дала інший — діє новий із форми
      if (x.text !== undefined && !PICTURE.test(el.dataset.b) && (el.dataset.b === 'date' || same(el, x))) write(el, x.text);
      style(el, x);
    }
  };

  // Елемент на іншому аркуші виглядає так само: оформлення переноситься разом із ним
  const bake = (el) => {
    const copy = el.cloneNode(true);
    const from = [el, ...$$('*', el)];
    [copy, ...$$('*', copy)].forEach((c, i) => {
      const css = getComputedStyle(from[i]);
      if (!(c instanceof HTMLElement)) return;
      for (const k of css) if (!/^(translate|scale|zoom|inset|animation|transition|perspective-origin)/.test(k)) c.style.setProperty(k, css.getPropertyValue(k));
    });
    return copy;
  };
  const natural = (el, sheet) => {
    let [x, y] = [0, 0];
    for (let n = el; n && n !== sheet; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
    return [x, y];
  };

  const after = (root, doc, layout) => {
    const { items = {}, extra = [], add = 0 } = layout ?? {};
    const box = root.querySelector('.pages');
    const sheets = () => $$('article.sheet', root);
    for (let i = 0; i < add && box; i += 1) {
      const p = sheets().at(-1).cloneNode(true);
      p.querySelector('.sbody').replaceChildren();
      p.classList.add('page', 'added');
      box.append(p);
    }
    const pages = sheets();
    const seen = {};
    const moved = [];
    pages.forEach((sheet, n) => {
      for (const el of $$('[data-b]', sheet)) {
        const k = el.dataset.b;
        // Абзац, поділений між аркушами: друга частина має власне місце
        if (k !== 'foot') { seen[k] = (seen[k] ?? 0) + 1; if (seen[k] > 1) el.dataset.b = `${k}~${seen[k] - 1}`; }
        const x = items[el.dataset.b];
        if (!x) continue;
        const to = k === 'foot' ? n : Math.min(pages.length - 1, Math.max(0, n + (x.dp ?? 0)));
        if (to !== n) moved.push([el, x, sheet, pages[to]]);
        else if (x.dx || x.dy) el.style.translate = `${x.dx ?? 0}px ${x.dy ?? 0}px`;
        if (x.s) { el.style.transformOrigin = '0 0'; el.style.scale = String(x.s); }
      }
    });
    for (const [el, x, sheet, target] of moved) {
      const [left, top] = natural(el, sheet);
      const copy = bake(el);
      Object.assign(copy.style, { position: 'absolute', margin: '0', inset: 'auto', left: `${left + (x.dx ?? 0)}px`, top: `${top + (x.dy ?? 0)}px`, width: `${el.offsetWidth + (el.matches('p, div') ? 0 : 1)}px`, height: `${el.offsetHeight}px` });
      target.append(copy);
      el.style.visibility = 'hidden';
      delete el.dataset.b;
    }
    for (const x of extra) {
      const page = pages[Math.min(x.page, pages.length - 1)];
      const el = Object.assign(document.createElement('div'), { className: 'xtext', innerHTML: Paper.rich(x.text).replace(/\n/g, '<br>') });
      el.dataset.b = x.id;
      Object.assign(el.style, { left: `${x.x}px`, top: `${x.y}px` });
      style(el, x);
      page?.append(el);
    }
    // Звідки все забрали, того останнього аркуша немає
    const stamps = (doc.stamps ?? []).map((s) => s.page).filter((n) => n < 99);
    while (moved.length && sheets().length > 1) {
      const list = sheets();
      const last = list.at(-1);
      if (last.matches('.added') || stamps.includes(list.length - 1) || $$('[data-b]', last).some((el) => el.dataset.b !== 'foot' && el.style.display !== 'none')) break;
      last.remove();
    }
    const list = sheets();
    if (!add && list.length === pages.length) return;
    list.forEach((p, i) => {
      const f = p.querySelector('.foot');
      let n = f?.querySelector('.pno');
      if (!f) return;
      if (list.length === 1) { n?.remove(); return; }
      if (!n) { n = Object.assign(document.createElement('span'), { className: 'pno' }); f.insertBefore(n, f.lastElementChild); }
      n.textContent = `Сторінка ${i + 1} з ${list.length}`;
    });
  };

  /** Показати документ у контейнері готовими аркушами. */
  Paper.show = (root, doc) => {
    root.innerHTML = Paper.paper(doc);
    mark(root);
    if (doc.layout) before(root, doc.layout.items ?? {});
    Paper.paginate(root, { exact: true });
    Paper.clampA4(root);
    after(root, doc, doc.layout);
    Paper.stamps(root, doc);
  };
  // Текст змінювали на аркуші — для Discord і форуму береться він
  const { plain } = Paper;
  Paper.plain = (doc) => {
    const items = doc.layout?.items ?? {};
    if (!Object.values(items).some((x) => x.text !== undefined || x.hide)) return plain(doc);
    const root = document.createElement('div');
    root.innerHTML = Paper.paper(doc);
    mark(root);
    before(root, structuredClone(items));
    const get = (k) => { const el = root.querySelector(`[data-b="${k}"]`); return el && el.style.display !== 'none' ? read(body(el)).replaceAll('**', '').replace(/\s*\n\s*/g, ' ') : ''; };
    const text = $$('.txt > p', root).filter((p) => p.style.display !== 'none').map((p) => `${p.matches('.dash') ? '- ' : ''}${read(body(p))}`);
    const title = get('ttl');
    return [`**${[get('kind'), get('kind2')].filter(Boolean).join(' ')} № ${doc.regNo}**`, ...(title ? [`**${title}**`] : []), '', ...text, '', `${get('pos')} ${get('nm')}`.trim(), get('date') || Paper.dlong(doc.publishedAt)].join('\n');
  };
  Paper.titleOf = (doc) => (doc.layout?.items.ttl?.text ?? doc.title ?? '').replaceAll('**', '').replace(/\s*\n\s*/g, ' ');
  Object.assign(Paper, { W, PICTURE, readText: (el) => read(body(el)), textBox: body });
})();
