//! Файли, мережа, діалоги й буфер обміну для ядра. Кожна команда — лише для вікна «core».
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::{only, Res};

/// Сервер бібліотеки зразків (package.json → libraryUrl).
pub const LIBRARY_HOST: &str = "ng-femida-library.nghelper-app.workers.dev";
/// Куди ядру можна ходити в мережу. Усе інше відхиляється тут, а не лише в JavaScript.
const HOSTS: [&str; 5] = ["discord.com", "discordapp.com", "ptb.discord.com", "canary.discord.com", LIBRARY_HOST];

pub fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(concat!("NG-Femida/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        .build()
        .expect("http")
}

/// Код помилки, як у Node (ENOENT, EBUSY…), щоб ядро показало зрозуміле пояснення.
pub fn io_err(e: std::io::Error) -> String {
    let code = match (e.kind(), e.raw_os_error()) {
        (_, Some(32 | 33)) => "EBUSY",
        (_, Some(112 | 39)) => "ENOSPC",
        (std::io::ErrorKind::NotFound, _) => "ENOENT",
        (std::io::ErrorKind::PermissionDenied, _) => "EACCES",
        (std::io::ErrorKind::AlreadyExists, _) => "EEXIST",
        _ => "EIO",
    };
    format!("{code}: {e}")
}

/// Папка даних — та сама, що й у версіях на Electron: %APPDATA%\NG Femida.
pub fn data_dir(app: &AppHandle) -> PathBuf {
    app.path().data_dir().unwrap_or_else(|_| PathBuf::from(".")).join("NG Femida")
}

#[tauri::command]
pub fn paths(window: WebviewWindow, app: AppHandle) -> Res<Value> {
    only(&window, "core")?;
    let p = app.path();
    Ok(json!({
        "userData": data_dir(&app),
        "documents": p.document_dir().map_err(|e| e.to_string())?,
        "temp": std::env::temp_dir().join("ng-femida"),
        "version": app.package_info().version.to_string(),
        "packaged": !cfg!(debug_assertions),
        "os": os_name(),
        // Самоперевірка збірки (CI): --selftest=<тека> — намалювати бланк у PNG і PDF туди й вийти
        "selftest": std::env::args().find_map(|a| a.strip_prefix("--selftest=").map(String::from)),
    }))
}

fn os_name() -> String {
    #[cfg(windows)]
    {
        use winreg::{enums::HKEY_LOCAL_MACHINE, RegKey};
        let k = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion");
        if let Ok(k) = k {
            let build: String = k.get_value("CurrentBuildNumber").unwrap_or_default();
            return format!("Windows 10.0.{build} {}", std::env::consts::ARCH);
        }
    }
    format!("{} {}", std::env::consts::OS, std::env::consts::ARCH)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteArgs {
    path: PathBuf,
    data: String,
    #[serde(default)]
    base64: bool,
    /// Записати повністю або ніяк: тимчасовий файл, fsync, перейменування
    #[serde(default)]
    atomic: bool,
}

#[tauri::command(async)]
pub fn fs_read(window: WebviewWindow, path: PathBuf, base64: bool) -> Res<String> {
    only(&window, "core")?;
    let buf = std::fs::read(&path).map_err(io_err)?;
    Ok(if base64 { B64.encode(buf) } else { String::from_utf8_lossy(&buf).into_owned() })
}

pub fn write_atomic(path: &Path, buf: &[u8]) -> std::io::Result<()> {
    let tmp = path.with_extension(format!("{}tmp", path.extension().map(|e| format!("{}.", e.to_string_lossy())).unwrap_or_default()));
    {
        let mut f = std::fs::File::create(&tmp)?;
        f.write_all(buf)?;
        f.sync_all()?;
    }
    std::fs::rename(&tmp, path)
}

#[tauri::command(async)]
pub fn fs_write(window: WebviewWindow, args: WriteArgs) -> Res<()> {
    only(&window, "core")?;
    let buf = if args.base64 { B64.decode(args.data.as_bytes()).map_err(|e| e.to_string())? } else { args.data.into_bytes() };
    if let Some(dir) = args.path.parent() {
        std::fs::create_dir_all(dir).map_err(io_err)?;
    }
    if args.atomic { write_atomic(&args.path, &buf) } else { std::fs::write(&args.path, buf) }.map_err(io_err)
}

#[tauri::command(async)]
pub fn fs_exists(window: WebviewWindow, path: PathBuf) -> Res<bool> {
    only(&window, "core")?;
    Ok(path.exists())
}

#[tauri::command(async)]
pub fn fs_mkdir(window: WebviewWindow, path: PathBuf) -> Res<()> {
    only(&window, "core")?;
    std::fs::create_dir_all(path).map_err(io_err)
}

#[tauri::command(async)]
pub fn fs_rename(window: WebviewWindow, from: PathBuf, to: PathBuf) -> Res<()> {
    only(&window, "core")?;
    std::fs::rename(from, to).map_err(io_err)
}

#[tauri::command(async)]
pub fn fs_copy(window: WebviewWindow, from: PathBuf, to: PathBuf) -> Res<()> {
    only(&window, "core")?;
    std::fs::copy(from, to).map(|_| ()).map_err(io_err)
}

#[tauri::command(async)]
pub fn fs_remove(window: WebviewWindow, path: PathBuf) -> Res<()> {
    only(&window, "core")?;
    let r = if path.is_dir() { std::fs::remove_dir_all(&path) } else { std::fs::remove_file(&path) };
    match r {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        r => r.map_err(io_err),
    }
}

/// Дані застосунку одним запитом під час запуску: femida.json, його копія .bak і зображення з теки assets.
/// Ядро тримає їх у пам’яті, а записує у фоні по черзі.
#[tauri::command(async)]
pub fn fs_preload(window: WebviewWindow, app: AppHandle) -> Res<Value> {
    only(&window, "core")?;
    let dir = data_dir(&app);
    let mut files = HashMap::new();
    let mut busy = vec![];
    let mut take = |p: PathBuf| match std::fs::read(&p) {
        Ok(b) => {
            files.insert(p.to_string_lossy().into_owned(), B64.encode(b));
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(_) => busy.push(p.to_string_lossy().into_owned()),
    };
    take(dir.join("femida.json"));
    take(dir.join("femida.json.bak"));
    if let Ok(rd) = std::fs::read_dir(dir.join("assets")) {
        for e in rd.flatten() {
            let p = e.path();
            if p.is_file() && e.metadata().map(|m| m.len() < 8_000_000).unwrap_or(false) {
                take(p);
            }
        }
    }
    Ok(json!({ "dir": dir, "files": files, "busy": busy }))
}

#[derive(Deserialize)]
pub struct Part {
    name: String,
    value: Option<String>,
    data: Option<String>,
    filename: Option<String>,
    mime: Option<String>,
}

#[derive(Deserialize)]
pub struct NetReq {
    url: String,
    #[serde(default)]
    method: String,
    #[serde(default)]
    headers: HashMap<String, String>,
    body: Option<String>,
    form: Option<Vec<Part>>,
    #[serde(default)]
    timeout: u64,
}

#[derive(Serialize)]
pub struct NetRes {
    status: u16,
    body: String,
}

/// Запит у мережу від ядра: лише HTTPS і лише до Discord та сервера бібліотеки. Переадресацій немає.
#[tauri::command]
pub async fn net(window: WebviewWindow, app: AppHandle, req: NetReq) -> Res<NetRes> {
    only(&window, "core")?;
    let url = url::Url::parse(&req.url).map_err(|_| "ERR_INVALID_URL".to_string())?;
    let host = url.host_str().unwrap_or_default();
    if url.scheme() != "https" || !HOSTS.contains(&host) {
        return Err("ERR_BLOCKED_BY_CLIENT: адреса поза дозволеними".into());
    }
    let method = reqwest::Method::from_bytes(if req.method.is_empty() { b"GET" } else { req.method.as_bytes() }).map_err(|e| e.to_string())?;
    let client = crate::state(&app).http.clone();
    let mut rb = client.request(method, url).timeout(Duration::from_millis(req.timeout.clamp(1000, 15 * 60_000)));
    for (k, v) in &req.headers {
        rb = rb.header(k, v);
    }
    if let Some(form) = req.form {
        let mut mp = reqwest::multipart::Form::new();
        for p in form {
            if let Some(d) = p.data {
                let bytes = B64.decode(d.as_bytes()).map_err(|e| e.to_string())?;
                let mut part = reqwest::multipart::Part::bytes(bytes).file_name(p.filename.unwrap_or_else(|| "file".into()));
                part = part.mime_str(p.mime.as_deref().unwrap_or("application/octet-stream")).map_err(|e| e.to_string())?;
                mp = mp.part(p.name, part);
            } else {
                mp = mp.text(p.name, p.value.unwrap_or_default());
            }
        }
        rb = rb.multipart(mp);
    } else if let Some(b) = req.body {
        rb = rb.body(b);
    }
    let r = rb.send().await.map_err(|e| {
        if e.is_timeout() { "TimeoutError".to_string() } else if e.is_connect() { format!("ERR_INTERNET_DISCONNECTED: {e}") } else { format!("ERR_FAILED: {e}") }
    })?;
    let status = r.status().as_u16();
    if r.content_length().unwrap_or(0) > 20_000_000 {
        return Err("ERR_FAILED: завелика відповідь".into());
    }
    let bytes = r.bytes().await.map_err(|e| format!("ERR_FAILED: {e}"))?;
    if bytes.len() > 20_000_000 {
        return Err("ERR_FAILED: завелика відповідь".into());
    }
    Ok(NetRes { status, body: String::from_utf8_lossy(&bytes).into_owned() })
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}

#[tauri::command]
pub async fn dialog_folder(window: WebviewWindow, app: AppHandle, title: String, dir: Option<PathBuf>) -> Res<Option<PathBuf>> {
    only(&window, "core")?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    let mut d = app.dialog().file().set_title(title);
    if let Some(dir) = dir {
        d = d.set_directory(dir);
    }
    if let Some(w) = main_window(&app) {
        d = d.set_parent(&w);
    }
    d.pick_folder(move |p| {
        let _ = tx.send(p.and_then(|p| p.into_path().ok()));
    });
    rx.await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dialog_save(window: WebviewWindow, app: AppHandle, title: String, path: PathBuf, filter: String, ext: String) -> Res<Option<PathBuf>> {
    only(&window, "core")?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    let mut d = app.dialog().file().set_title(title).add_filter(filter, &[ext.as_str()]);
    if let Some(dir) = path.parent() {
        d = d.set_directory(dir);
    }
    if let Some(name) = path.file_name() {
        d = d.set_file_name(name.to_string_lossy());
    }
    if let Some(w) = main_window(&app) {
        d = d.set_parent(&w);
    }
    d.save_file(move |p| {
        let _ = tx.send(p.and_then(|p| p.into_path().ok()));
    });
    rx.await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dialog_open(window: WebviewWindow, app: AppHandle, title: String, filter: String, ext: String) -> Res<Option<PathBuf>> {
    only(&window, "core")?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    // ext: одне розширення або кілька через кому («json,femida»)
    let exts: Vec<&str> = ext.split(',').map(str::trim).filter(|e| !e.is_empty()).collect();
    let mut d = app.dialog().file().set_title(title).add_filter(filter, &exts);
    if let Some(w) = main_window(&app) {
        d = d.set_parent(&w);
    }
    d.pick_file(move |p| {
        let _ = tx.send(p.and_then(|p| p.into_path().ok()));
    });
    rx.await.map_err(|e| e.to_string())
}

/// Сторінка в браузері чи в програмі Discord. Лише https і discord://.
#[tauri::command]
pub fn open_url(window: WebviewWindow, app: AppHandle, url: String) -> Res<()> {
    only(&window, "core")?;
    let u = url::Url::parse(&url).map_err(|_| "Неправильна адреса.".to_string())?;
    if !matches!(u.scheme(), "https" | "discord") {
        return Err("Неправильна адреса.".into());
    }
    app.opener().open_url(u.as_str(), None::<&str>).map_err(|e| e.to_string())
}

/// Відкрити файл чи папку програмою Windows. Повертає порожній рядок, як shell.openPath в Electron, або текст помилки.
#[tauri::command]
pub fn open_path(window: WebviewWindow, app: AppHandle, path: PathBuf) -> Res<String> {
    only(&window, "core")?;
    Ok(match app.opener().open_path(path.to_string_lossy(), None::<&str>) {
        Ok(()) => String::new(),
        Err(e) => e.to_string(),
    })
}

#[tauri::command]
pub fn reveal(window: WebviewWindow, app: AppHandle, path: PathBuf) -> Res<()> {
    only(&window, "core")?;
    app.opener().reveal_item_in_dir(path).map_err(|e| e.to_string())
}

/// Чи встановлено програму для посилань name:// (наприклад, Discord).
#[tauri::command]
pub fn has_protocol(window: WebviewWindow, name: String) -> Res<bool> {
    only(&window, "core")?;
    #[cfg(windows)]
    {
        use winreg::{enums::*, RegKey};
        if !name.chars().all(|c| c.is_ascii_alphanumeric()) {
            return Ok(false);
        }
        let key = format!("Software\\Classes\\{name}\\shell\\open\\command");
        Ok(RegKey::predef(HKEY_CURRENT_USER).open_subkey(&key).is_ok() || RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(&key).is_ok())
    }
    // macOS: застосунок Discord лежить у «Програмах»
    #[cfg(target_os = "macos")]
    {
        if name != "discord" {
            return Ok(false);
        }
        let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
        Ok(Path::new("/Applications/Discord.app").exists() || home.join("Applications/Discord.app").exists())
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = name;
        Ok(false)
    }
}

#[tauri::command]
pub fn clip_text(window: WebviewWindow, app: AppHandle, text: String) -> Res<()> {
    only(&window, "core")?;
    app.clipboard().write_text(text).map_err(|e| e.to_string())
}

/// Аркуш як зображення в буфері обміну: вставляється в Discord, Word, Paint.
#[tauri::command(async)]
pub fn clip_png(window: WebviewWindow, app: AppHandle, png: String) -> Res<()> {
    only(&window, "core")?;
    let bytes = B64.decode(png.as_bytes()).map_err(|e| e.to_string())?;
    let img = image::load_from_memory_with_format(&bytes, image::ImageFormat::Png).map_err(|e| e.to_string())?.to_rgba8();
    let (w, h) = img.dimensions();
    app.clipboard().write_image(&tauri::image::Image::new_owned(img.into_raw(), w, h)).map_err(|e| e.to_string())
}

/// Файли в буфері обміну: одне Ctrl+V прикріплює всі аркуші до повідомлення. Засобом Windows, як і раніше.
#[tauri::command]
pub async fn clip_files(window: WebviewWindow, files: Vec<PathBuf>) -> Res<bool> {
    only(&window, "core")?;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
        let shell = PathBuf::from(root).join("System32\\WindowsPowerShell\\v1.0\\powershell.exe");
        let list = files.iter().map(|f| f.to_string_lossy().into_owned()).collect::<Vec<_>>().join("|");
        let ok = tokio::task::spawn_blocking(move || {
            std::process::Command::new(shell)
                .args(["-NoProfile", "-NonInteractive", "-STA", "-Command", "$ErrorActionPreference = 'Stop'; Set-Clipboard -LiteralPath ($env:FEMIDA_FILES -split '\\|')"])
                .env("FEMIDA_FILES", list)
                .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
        })
        .await
        .unwrap_or(false);
        Ok(ok)
    }
    #[cfg(not(windows))]
    {
        let _ = files;
        Ok(false)
    }
}

/// Вихід із застосунку на прохання ядра (лише після самоперевірки).
#[tauri::command]
pub fn exit_app(window: WebviewWindow, app: AppHandle, code: i32) -> Res<()> {
    only(&window, "core")?;
    app.exit(code);
    Ok(())
}
