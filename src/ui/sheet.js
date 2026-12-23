/* Викликає render.rs (через події нижче): draw(doc) — скільки вийшло аркушів, rect(i) — де на сторінці починається аркуш */
(() => {
  const root = document.getElementById('r');
  const frame = () => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); setTimeout(r, 400); });
  window.draw = async (doc) => {
    root.innerHTML = Paper.paper(doc);
    await document.fonts.ready;
    await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
    Paper.show(root, doc);
    await document.fonts.ready;
    await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
    await frame();
    return document.querySelectorAll('article.sheet').length;
  };
  window.rect = (i) => {
    const r = document.querySelectorAll('article.sheet')[i].getBoundingClientRect();
    return { y: r.top + window.scrollY };
  };
})();

/* Tauri: вікно аркуша отримує документ від Rust (render.rs) і повертає, де починається кожен аркуш */
(() => {
  const { invoke } = window.__TAURI__.core;
  // Подія лише для цього вікна: кілька аркушів можуть малюватися одночасно
  window.__TAURI__.webviewWindow.getCurrentWebviewWindow().listen('draw', async (e) => {
    let ys = [];
    try {
      const n = await window.draw(e.payload);
      ys = Array.from({ length: n }, (_, i) => window.rect(i).y);
    } finally {
      invoke('sheet_drawn', { ys });
    }
  }).then(() => invoke('sheet_ready'));
})();
