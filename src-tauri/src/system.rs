//! Вікно, значок біля годинника, сповіщення, автозапуск, перетягування й оновлення.
use std::path::PathBuf;
use std::time::Duration;

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_updater::UpdaterExt;

use crate::{only, state, Res, IDENT, TITLE};

/// Оновлення перевіряються після запуску й далі раз на 3 години.
const UPDATE_EVERY: Duration = Duration::from_secs(3 * 3600);
/// Розклад: ядро перевіряє заплановане з таким кроком (таймери прихованого вікна Windows пригальмовує).
const TICK: Duration = Duration::from_secs(5);

/// Вікна показують лише сторінки самого застосунку: жодних переходів на сайти.
pub fn own_page(url: &url::Url) -> bool {
    url.scheme() == "tauri" || (url.scheme() == "http" && url.host_str() == Some("tauri.localhost"))
}

/// Відкрити вікно або показати вже відкрите. doc — відкрити цей документ.
pub fn open_window(app: &AppHandle, doc: Option<String>) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        if let Some(d) = doc {
            let _ = app.emit_to("main", "open", d);
        }
        return;
    }
    let hash = doc.filter(|d| d.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')).map(|d| format!("#doc={d}")).unwrap_or_default();
    let built = WebviewWindowBuilder::new(app, "main", WebviewUrl::App(format!("index.html{hash}").into()))
        .title(TITLE)
        .inner_size(1440.0, 900.0)
        .min_inner_size(1080.0, 680.0)
        .background_color(tauri::window::Color(7, 10, 20, 255))
        .theme(Some(tauri::Theme::Dark))
        .center()
        .on_navigation(own_page)
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .build();
    let Ok(win) = built else { return };
    let handle = app.clone();
    win.on_window_event(move |e| match e {
        // Спершу інтерфейс зберігає чернетку (подія closing), потім сам закриває вікно. Не встиг за 3 с — закриваємо так
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            let _ = handle.emit_to("main", "closing", ());
            let h = handle.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_secs(3)).await;
                if let Some(w) = h.get_webview_window("main") {
                    let _ = w.destroy();
                }
            });
        }
        WindowEvent::Destroyed => {
            let h = handle.clone();
            let notice = {
                let st = state(&h);
                let mut life = st.life.lock().unwrap();
                let show = life.pending > 0 && !life.told_tray;
                if show {
                    life.told_tray = true;
                }
                show
            };
            if notice {
                show_toast(&h, "Феміда NG працює далі", "Є заплановані публікації. Значок застосунку — біля годинника.", None);
            }
            maybe_quit(&h);
        }
        _ => {}
    });
}

/// Без вікна застосунок живе, лише поки є що надсилати. Хвилина — щоб встигнути натиснути на сповіщення.
pub fn maybe_quit(app: &AppHandle) {
    let h = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(60)).await;
        let idle = {
            let st = state(&h);
            let life = st.life.lock().unwrap();
            life.pending == 0 && !life.busy
        };
        if idle && h.get_webview_window("main").is_none() {
            request_exit(&h);
        }
    });
}

/// Ядро повідомляє: скільки запланованого, чи йде надсилання, чи дозволено автозапуск.
#[tauri::command]
pub fn lifecycle(window: WebviewWindow, app: AppHandle, pending: usize, busy: bool, autostart: bool) -> Res<()> {
    only(&window, "core")?;
    let st = state(&app);
    let was_busy = {
        let mut life = st.life.lock().unwrap();
        let was = life.busy || life.pending > 0;
        life.pending = pending;
        life.busy = busy;
        life.autostart = autostart;
        was
    };
    set_tray(&app, pending)?;
    set_autostart(pending > 0 && autostart);
    // Без вікна й без справ (наприклад, автозапуск, а запланованого вже немає) застосунок не лишається висіти
    let _ = was_busy;
    if pending == 0 && !busy && app.get_webview_window("main").is_none() {
        maybe_quit(&app);
    }
    Ok(())
}

fn set_tray(app: &AppHandle, pending: usize) -> Res<()> {
    let st = state(app);
    let mut tray = st.tray.lock().unwrap();
    if pending == 0 {
        if let Some(t) = tray.take() {
            let _ = app.remove_tray_by_id(t.id());
        }
        return Ok(());
    }
    if tray.is_none() {
        let open = MenuItem::with_id(app, "open", "Відкрити", true, None::<&str>).map_err(|e| e.to_string())?;
        let quit = MenuItem::with_id(app, "quit", "Вийти (заплановане не надішлеться)", true, None::<&str>).map_err(|e| e.to_string())?;
        let menu = Menu::with_items(app, &[&open, &quit]).map_err(|e| e.to_string())?;
        let mut b = TrayIconBuilder::with_id("femida").menu(&menu).show_menu_on_left_click(false);
        if let Some(icon) = app.default_window_icon() {
            b = b.icon(icon.clone());
        }
        let t = b
            .on_menu_event(|app, e| match e.id().as_ref() {
                "open" => open_window(app, None),
                "quit" => request_exit(app),
                _ => {}
            })
            .on_tray_icon_event(|t, e| {
                if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                    open_window(t.app_handle(), None);
                }
            })
            .build(app)
            .map_err(|e| e.to_string())?;
        *tray = Some(t);
    }
    if let Some(t) = tray.as_ref() {
        let _ = t.set_tooltip(Some(format!("Феміда NG: заплановано {pending}")));
    }
    Ok(())
}

/// Автозапуск з Windows (лише коли є заплановане): той самий запис, що й у версіях на Electron.
fn set_autostart(on: bool) {
    #[cfg(windows)]
    {
        if cfg!(debug_assertions) {
            return;
        }
        use winreg::{enums::*, RegKey};
        let Ok((run, _)) = RegKey::predef(HKEY_CURRENT_USER).create_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Run") else { return };
        if on {
            if let Ok(exe) = std::env::current_exe() {
                let _ = run.set_value("NG Femida", &format!("\"{}\" --tray", exe.display()));
            }
        } else {
            let _ = run.delete_value("NG Femida");
        }
    }
    // macOS: агент входу користувача (~/Library/LaunchAgents) — запуск у трей після входу в систему
    #[cfg(target_os = "macos")]
    {
        if cfg!(debug_assertions) {
            return;
        }
        let Some(home) = std::env::var_os("HOME") else { return };
        let plist = std::path::PathBuf::from(home).join("Library/LaunchAgents/ng.femida.app.plist");
        if on {
            if let Ok(exe) = std::env::current_exe() {
                let esc = |s: &str| s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
                let body = format!(
                    "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\"><dict><key>Label</key><string>ng.femida.app</string><key>ProgramArguments</key><array><string>{}</string><string>--tray</string></array><key>RunAtLoad</key><true/></dict></plist>\n",
                    esc(&exe.to_string_lossy())
                );
                if let Some(dir) = plist.parent() {
                    let _ = std::fs::create_dir_all(dir);
                }
                let _ = std::fs::write(&plist, body);
            }
        } else {
            let _ = std::fs::remove_file(&plist);
        }
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    let _ = on;
}

pub fn show_toast(app: &AppHandle, title: &str, body: &str, doc: Option<String>) {
    #[cfg(windows)]
    {
        use tauri_winrt_notification::Toast;
        let h = app.clone();
        let _ = Toast::new(IDENT).title(title).text1(body).on_activated(move |_| {
            let h2 = h.clone();
            let d = doc.clone();
            let _ = h.run_on_main_thread(move || open_window(&h2, d));
            Ok(())
        }).show();
    }
    // macOS: звичайне сповіщення системи (натискання відкриває застосунок)
    #[cfg(target_os = "macos")]
    {
        let q = |s: &str| s.replace('\\', "\\\\").replace('"', "\\\"");
        let script = format!("display notification \"{}\" with title \"{}\"", q(body), q(title));
        let _ = std::process::Command::new("/usr/bin/osascript").args(["-e", &script]).spawn();
        let _ = (app, doc, IDENT);
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    let _ = (app, title, body, doc, IDENT);
}

#[tauri::command]
pub fn notify(window: WebviewWindow, app: AppHandle, title: String, body: String, doc: Option<String>) -> Res<()> {
    only(&window, "core")?;
    show_toast(&app, &title, &body, doc.filter(|d| !d.is_empty()));
    Ok(())
}

#[derive(Clone)]
pub struct DragFiles {
    pub files: Vec<PathBuf>,
    pub icon: Vec<u8>,
}

/// Ядро записало аркуші у тимчасові файли: їх можна перетягнути з вікна в Discord чи папку.
#[tauri::command(async)]
pub fn prepare_drag(window: WebviewWindow, app: AppHandle, id: String, files: Vec<PathBuf>, icon: String) -> Res<()> {
    only(&window, "core")?;
    let icon = B64.decode(icon.as_bytes()).map_err(|e| e.to_string())?;
    // Значок перетягування — зменшений перший аркуш
    let small = image::load_from_memory(&icon).map(|i| i.thumbnail(96, 136)).ok().and_then(|i| {
        let mut out = std::io::Cursor::new(vec![]);
        i.write_to(&mut out, image::ImageFormat::Png).ok().map(|_| out.into_inner())
    });
    let st = state(&app);
    let mut d = st.drags.lock().unwrap();
    d.clear();
    d.insert(id, DragFiles { files, icon: small.unwrap_or(icon) });
    Ok(())
}

pub fn start_drag(window: &WebviewWindow, item: DragFiles) -> Res<()> {
    #[cfg(any(windows, target_os = "macos"))]
    {
        let w = window.clone();
        window
            .run_on_main_thread(move || {
                let _ = drag::start_drag(&w, drag::DragItem::Files(item.files), drag::Image::Raw(item.icon), |_, _| {}, drag::Options::default());
            })
            .map_err(|e| e.to_string())
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = (window, item);
        Ok(())
    }
}

/// Нова версія з GitHub: завантажується у фоні, перевіряється підписом власника (вбудований ключ у tauri.conf.json).
#[allow(dead_code)]
pub fn start_updater(app: AppHandle) {
    if cfg!(debug_assertions) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        loop {
            let _ = check_update(&app).await;
            tokio::time::sleep(UPDATE_EVERY).await;
        }
    });
}

async fn check_update(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    if state(app).update.lock().unwrap().is_some() {
        return Ok(());
    }
    let Some(update) = app.updater()?.check().await? else { return Ok(()) };
    let bytes = update.download(|_, _| {}, || {}).await?;
    let version = update.version.clone();
    *state(app).update.lock().unwrap() = Some((update, bytes));
    app.emit_to("core", "update", &version)?;
    if app.get_webview_window("main").is_none() {
        show_toast(app, &format!("Вийшла Феміда NG {version}"), "Відкрийте застосунок і натисніть «Оновити».", None);
    }
    Ok(())
}

/// «Оновити»: установник замінює застосунок і відкриває його знову.
#[tauri::command]
pub fn install_update(window: WebviewWindow, app: AppHandle) -> Res<()> {
    only(&window, "core")?;
    let taken = state(&app).update.lock().unwrap().take();
    let Some((update, bytes)) = taken else { return Err("Нової версії ще немає.".into()) };
    // Установник закриває застосунок сам і відкриває нову версію
    update.install(bytes).map_err(|e| e.to_string())?;
    app.restart();
}

/// Вийти, давши ядру дописати дані на диск (не довше кількох секунд).
pub fn request_exit(app: &AppHandle) {
    let _ = app.emit_to("core", "quit", ());
    let h = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(5)).await;
        h.exit(0);
    });
}

/// Застосунок закривається, а нову версію вже завантажено — ставимо її зараз.
pub fn install_on_exit(app: &AppHandle) {
    let taken = state(app).update.lock().unwrap().take();
    if let Some((update, bytes)) = taken {
        // Без перезапуску: людина саме вийшла (або застосунок закрився сам) — заплановане не має надіслатися
        let _ = update.restart_after_install(false).install(bytes);
    }
}

/// Крок розкладу для ядра.
pub fn start_ticker(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(TICK).await;
            let _ = app.emit_to("core", "tick", ());
        }
    });
}
