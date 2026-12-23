//! Феміда NG на Tauri. Два вікна-вебперегляди:
//! - «core» — приховане ядро: правила документів, журнал, розклад (той самий JavaScript, що й раніше). Лише воно
//!   має доступ до файлів, мережі й системи — через команди нижче (capabilities/core.json).
//! - «main» — інтерфейс. Він уміє тільки попросити ядро виконати дію (`call`) і перетягнути аркуші.
//!
//! Аркуші для PNG і PDF малює тимчасове невидиме вікно «sheet-N» (render.rs).

mod bridge;
mod host;
mod oauth;
mod render;
mod secure;
mod system;

use std::collections::HashMap;
use std::sync::atomic::AtomicU64;
use std::sync::Mutex;

use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

pub const IDENT: &str = "ng.femida.app";
pub const TITLE: &str = "Феміда NG";

#[derive(Default)]
pub struct Life {
    pub pending: usize,
    pub busy: bool,
    pub autostart: bool,
    pub told_tray: bool,
}

pub struct Femida {
    pub calls: Mutex<HashMap<u64, tokio::sync::oneshot::Sender<serde_json::Value>>>,
    pub next: AtomicU64,
    pub ready: tokio::sync::watch::Sender<bool>,
    pub sheets: Mutex<HashMap<String, tokio::sync::oneshot::Sender<serde_json::Value>>>,
    pub drags: Mutex<HashMap<String, system::DragFiles>>,
    pub life: Mutex<Life>,
    pub tray: Mutex<Option<tauri::tray::TrayIcon>>,
    pub update: Mutex<Option<(tauri_plugin_updater::Update, Vec<u8>)>>,
    pub oauth: oauth::Slots,
    pub http: reqwest::Client,
}

pub fn run() {
    let tray_only = std::env::args().any(|a| a == "--tray");
    let (ready, _) = tokio::sync::watch::channel(false);
    let state = Femida {
        calls: Mutex::default(),
        next: AtomicU64::new(1),
        ready,
        sheets: Mutex::default(),
        drags: Mutex::default(),
        life: Mutex::default(),
        tray: Mutex::default(),
        update: Mutex::default(),
        oauth: oauth::Slots::default(),
        http: host::client(),
    };

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| system::open_window(app, None)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            bridge::call, bridge::drag, bridge::close_ready,
            bridge::core_ready, bridge::reply, bridge::push, system::lifecycle,
            host::paths, host::fs_read, host::fs_write, host::fs_exists, host::fs_mkdir, host::fs_rename, host::fs_copy,
            host::fs_remove, host::fs_preload, host::net, secure::secrets,
            host::dialog_folder, host::dialog_save, host::dialog_open, host::open_url, host::open_path, host::reveal,
            host::has_protocol, host::clip_text, host::clip_png, host::clip_files, system::prepare_drag, system::notify,
            render::render, render::sheet_ready, render::sheet_drawn, oauth::oauth_listen, oauth::oauth_code,
            oauth::oauth_stop, system::install_update, host::exit_app,
        ])
        .setup(move |app| {
            // Ядро живе весь час роботи застосунку, навіть коли вікно закрите й лишився значок біля годинника
            WebviewWindowBuilder::new(app, "core", WebviewUrl::App("core.html".into()))
                .title("Феміда NG — ядро")
                .visible(false)
                .skip_taskbar(true)
                .build()?;
            let selftest = std::env::args().any(|a| a.starts_with("--selftest="));
            if !tray_only && !selftest {
                system::open_window(app.handle(), None);
            }
            // Неофіційна збірка: оновлень автора не шукає, інакше його випуск замінив би її
            system::start_ticker(app.handle().clone());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Феміда NG не запустилася");

    app.run(|handle, event| match event {
        // Останнє вікно закрито: застосунок живе, поки є заплановане (рішення — у system::maybe_quit)
        RunEvent::ExitRequested { api, code, .. } if code.is_none() => {
            api.prevent_exit();
            system::maybe_quit(handle);
        }
        RunEvent::Exit => system::install_on_exit(handle),
        _ => {}
    });
}

/// Помилка команди: зрозумілий рядок для ядра.
pub type Res<T> = Result<T, String>;

pub fn only(w: &tauri::WebviewWindow, label: &str) -> Res<()> {
    if w.label() == label { Ok(()) } else { Err("EPERM: команда недоступна цьому вікну".into()) }
}

pub fn state(app: &tauri::AppHandle) -> tauri::State<'_, Femida> {
    app.state::<Femida>()
}
