/* Зв’язок інтерфейсу з ядром застосунку (Tauri). Інтерфейс уміє лише попросити дію й отримати відповідь. */
(() => {
  const { invoke } = window.__TAURI__.core;
  // Лише події, адресовані цьому вікну
  const me = window.__TAURI__.webviewWindow.getCurrentWebviewWindow();
  const listen = (name, fn) => me.listen(name, fn);
  const EVENTS = ['jobs', 'open', 'update', 'rules'];
  // Збереження перед закриттям вікна (чернетка редактора)
  const saving = [];
  window.femida = {
    call: (name, arg) => invoke('call', { name, arg: arg ?? null }),
    drag: (id) => { invoke('drag', { id }).catch(() => {}); },
    on: (name, fn) => { if (EVENTS.includes(name)) listen(name, (e) => fn(e.payload)); },
    flush: (arg, name = 'saveDraft') => { saving.push(invoke('call', { name, arg }).catch(() => {})); },
  };
  // Повідомлення ядра (наприклад, дані не вдалося зберегти)
  listen('toast', (e) => { if (window.UI?.toast) window.UI.toast(String(e.payload), { bad: true }); });
  // Вікно закривається: редактор зберігає чернетку, потім вікно закривається само
  listen('closing', async () => {
    window.dispatchEvent(new Event('beforeunload'));
    await Promise.all(saving);
    invoke('close_ready');
  });
  document.documentElement.classList.add('tauri');
})();
