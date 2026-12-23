//! Зв’язок інтерфейсу з ядром. Інтерфейс просить дію (`call`), ядро відповідає (`reply`) і саме повідомляє про зміни (`push`).
use std::sync::atomic::Ordering;
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

use crate::{only, state, Res};

// Події, які ядро може надіслати інтерфейсу. Інших інтерфейс не отримує
const PUSH: [&str; 5] = ["jobs", "open", "update", "rules", "toast"];
// Найдовша дія — вхід через Discord (до 5 хвилин) і надсилання великої кількості аркушів
const WAIT: Duration = Duration::from_secs(15 * 60);

/// Дія з інтерфейсу. Відповідь — завжди об’єкт { ok, value | error } від ядра.
#[tauri::command]
pub async fn call(window: WebviewWindow, app: AppHandle, name: String, arg: Value) -> Res<Value> {
    only(&window, "main")?;
    if name.len() > 64 || !name.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("Невідома дія.".into());
    }
    let st = state(&app);
    // Перші секунди після запуску ядро ще завантажується
    let mut ready = st.ready.subscribe();
    tokio::time::timeout(Duration::from_secs(60), ready.wait_for(|r| *r)).await.map_err(|_| "Ядро застосунку не запустилося.".to_string())?.map_err(|e| e.to_string())?;
    let id = st.next.fetch_add(1, Ordering::Relaxed);
    let (tx, rx) = tokio::sync::oneshot::channel();
    st.calls.lock().unwrap().insert(id, tx);
    if let Err(e) = app.emit_to("core", "call", json!({ "id": id, "name": name, "arg": arg })) {
        st.calls.lock().unwrap().remove(&id);
        return Err(e.to_string());
    }
    let out = tokio::time::timeout(WAIT, rx).await;
    st.calls.lock().unwrap().remove(&id);
    match out {
        Ok(Ok(v)) => Ok(v),
        _ => Ok(json!({ "ok": false, "error": "Застосунок не відповів. Спробуйте ще раз." })),
    }
}

#[tauri::command]
pub fn core_ready(window: WebviewWindow, app: AppHandle) -> Res<()> {
    only(&window, "core")?;
    state(&app).ready.send_replace(true);
    Ok(())
}

#[tauri::command]
pub fn reply(window: WebviewWindow, app: AppHandle, id: u64, value: Value) -> Res<()> {
    only(&window, "core")?;
    if let Some(tx) = state(&app).calls.lock().unwrap().remove(&id) {
        let _ = tx.send(value);
    }
    Ok(())
}

#[tauri::command]
pub fn push(window: WebviewWindow, app: AppHandle, name: String, arg: Value) -> Res<()> {
    only(&window, "core")?;
    if !PUSH.contains(&name.as_str()) {
        return Err("Невідома подія.".into());
    }
    if app.get_webview_window("main").is_some() {
        app.emit_to("main", &name, arg).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Перетягування аркушів з вікна: файли заздалегідь підготувало ядро (prepare_drag).
// async: перетягування — модальний цикл Windows, його не можна починати всередині обробника WebView2
#[tauri::command]
pub async fn drag(window: WebviewWindow, app: AppHandle, id: String) -> Res<()> {
    only(&window, "main")?;
    let item = state(&app).drags.lock().unwrap().get(&id).cloned();
    match item {
        Some(files) => crate::system::start_drag(&window, files),
        None => Ok(()),
    }
}

/// Інтерфейс зберіг чернетку — вікно можна закривати.
#[tauri::command]
pub async fn close_ready(window: WebviewWindow) -> Res<()> {
    only(&window, "main")?;
    window.destroy().map_err(|e| e.to_string())
}
