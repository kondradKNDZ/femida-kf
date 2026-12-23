//! Повернення з Discord після входу: короткочасний сервер лише на 127.0.0.1, лише для однієї відповіді з потрібним state.
use std::collections::HashMap;
use std::sync::Mutex;

use tauri::{AppHandle, WebviewWindow};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;

use crate::{only, state, Res};

const PORTS: [u16; 3] = [47811, 47812, 47813];

type Answer = Result<String, String>;

#[derive(Default)]
pub struct Slots(Mutex<HashMap<u16, Slot>>);

struct Slot {
    code: Option<oneshot::Receiver<Answer>>,
    stop: Option<oneshot::Sender<()>>,
}

fn page(title: &str, text: &str) -> String {
    format!("<!doctype html><html lang=\"uk\"><meta charset=\"utf-8\"><title>Феміда NG</title><body style=\"margin:0;height:100vh;display:grid;place-items:center;background:#070a14;color:#eef2fb;font:18px/1.5 'Segoe UI',sans-serif;text-align:center\"><div><h1>{title}</h1><p>{text}</p></div></body></html>")
}

/// Почати чекати. → порт, на який Discord поверне людину.
#[tauri::command]
pub async fn oauth_listen(window: WebviewWindow, app: AppHandle, state_token: String) -> Res<u16> {
    only(&window, "core")?;
    let mut listener = None;
    for p in PORTS {
        if let Ok(l) = TcpListener::bind(("127.0.0.1", p)).await {
            listener = Some(l);
            break;
        }
    }
    let listener = listener.ok_or("port")?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let (tx, rx) = oneshot::channel::<Answer>();
    let (stop_tx, mut stop_rx) = oneshot::channel::<()>();
    state(&app).oauth.0.lock().unwrap().insert(port, Slot { code: Some(rx), stop: Some(stop_tx) });
    let tx = std::sync::Arc::new(Mutex::new(Some(tx)));
    let done = std::sync::Arc::new(tokio::sync::Notify::new());
    tokio::spawn(async move {
        loop {
            let conn = tokio::select! {
                c = listener.accept() => c,
                _ = &mut stop_rx => break,
                _ = done.notified() => break,
            };
            let Ok((sock, _)) = conn else { continue };
            // Кожне з’єднання окремо: браузер відкриває й «порожні» з’єднання наперед, вони не мають затримувати відповідь
            let (tx, done, token) = (tx.clone(), done.clone(), state_token.clone());
            tokio::spawn(async move {
                if serve(sock, &token, &tx).await {
                    // Сторінці вистачить пів секунди, щоб показатися, потім сервер закривається
                    tokio::time::sleep(std::time::Duration::from_millis(500)).await;
                    done.notify_one();
                }
            });
        }
    });
    Ok(port)
}

/// Одна відповідь браузеру. → true, якщо це було повернення з Discord для цього входу.
async fn serve(mut sock: tokio::net::TcpStream, token: &str, tx: &Mutex<Option<oneshot::Sender<Answer>>>) -> bool {
    let mut buf = vec![0u8; 8192];
    let n = match tokio::time::timeout(std::time::Duration::from_secs(10), sock.read(&mut buf)).await {
        Ok(Ok(n)) => n,
        _ => return false,
    };
    let head = String::from_utf8_lossy(&buf[..n]);
    let target = head.lines().next().and_then(|l| l.split(' ').nth(1)).unwrap_or("");
    let url = url::Url::parse(&format!("http://127.0.0.1{target}")).ok();
    let q = |k: &str| url.as_ref().and_then(|u| u.query_pairs().find(|(a, _)| a == k).map(|(_, v)| v.into_owned()));
    let ours = url.as_ref().map(|u| u.path() == "/callback").unwrap_or(false) && q("state").as_deref() == Some(token);
    let code = if ours { q("code") } else { None };
    let body = if !ours {
        String::new()
    } else if code.is_some() {
        page("Готово", "Цю вкладку можна закрити й повернутися до «Феміди NG».")
    } else {
        page("Вхід скасовано", "Цю вкладку можна закрити й повернутися до «Феміди NG».")
    };
    let status = if ours { "200 OK" } else { "404 Not Found" };
    let resp = format!("HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}", body.len());
    let _ = sock.write_all(resp.as_bytes()).await;
    let _ = sock.shutdown().await;
    if ours {
        if let Some(tx) = tx.lock().unwrap().take() {
            let _ = tx.send(code.ok_or_else(|| "cancel".to_string()));
        }
    }
    ours
}

/// Дочекатися коду. Помилки: cancel — людина відмовилась, stop — спробу скасовано.
#[tauri::command]
pub async fn oauth_code(window: WebviewWindow, app: AppHandle, port: u16) -> Res<String> {
    only(&window, "core")?;
    let rx = state(&app).oauth.0.lock().unwrap().get_mut(&port).and_then(|s| s.code.take()).ok_or("stop")?;
    rx.await.unwrap_or_else(|_| Err("stop".into()))
}

#[tauri::command]
pub fn oauth_stop(window: WebviewWindow, app: AppHandle, port: u16) -> Res<()> {
    only(&window, "core")?;
    if let Some(mut s) = state(&app).oauth.0.lock().unwrap().remove(&port) {
        if let Some(stop) = s.stop.take() {
            let _ = stop.send(());
        }
    }
    Ok(())
}
