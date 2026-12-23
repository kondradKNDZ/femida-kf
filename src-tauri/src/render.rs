//! PNG і PDF. Тимчасове вікно sheet.html верстає той самий бланк, що й перегляд (аркуш 794 px), а знімок робить
//! сам рушій WebView2 через протокол DevTools: Page.captureScreenshot (удвічі більший) і Page.printToPDF.
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::{only, state, Res};

const W: f64 = 794.0;
const H: f64 = 1123.0;
const SCALE: f64 = 2.0;
const TIMEOUT: Duration = Duration::from_secs(30);
static NEXT: AtomicU64 = AtomicU64::new(1);

/// kind: png | pdf → список base64 (PNG — по аркушу, PDF — один файл).
#[tauri::command]
pub async fn render(window: WebviewWindow, app: AppHandle, kind: String, doc: Value) -> Res<Vec<String>> {
    only(&window, "core")?;
    let label = format!("sheet-{}", NEXT.fetch_add(1, Ordering::Relaxed));
    let (ready_tx, ready_rx) = tokio::sync::oneshot::channel();
    state(&app).sheets.lock().unwrap().insert(format!("{label}:ready"), ready_tx);
    let (drawn_tx, drawn_rx) = tokio::sync::oneshot::channel();
    state(&app).sheets.lock().unwrap().insert(format!("{label}:drawn"), drawn_tx);
    // Вікно поза екраном: невидимі вікна WebView2 не малює, а це людина не побачить
    let sheet = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("sheet.html".into()))
        .title("Бланк")
        .inner_size(W, H)
        .position(-32000.0, -32000.0)
        .decorations(false)
        .skip_taskbar(true)
        .focused(false)
        .resizable(false)
        .visible(true)
        .on_navigation(crate::system::own_page)
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .build();
    let sheet = match sheet {
        Ok(s) => s,
        Err(e) => {
            state(&app).sheets.lock().unwrap().retain(|k, _| !k.starts_with(&format!("{label}:")));
            return Err(e.to_string());
        }
    };
    let out = tokio::time::timeout(TIMEOUT, async {
        ready_rx.await.map_err(|_| "бланк не відкрився".to_string())?;
        engine::prepare(&sheet).await?;
        sheet.emit_to(&label, "draw", &doc).map_err(|e| e.to_string())?;
        let drawn: Value = drawn_rx.await.map_err(|_| "бланк не сформувався".to_string())?;
        let ys: Vec<f64> = drawn["ys"].as_array().map(|a| a.iter().filter_map(|v| v.as_f64()).collect()).unwrap_or_default();
        if ys.is_empty() {
            return Err("Не вдалося сформувати бланк.".to_string());
        }
        if kind == "pdf" {
            return Ok(vec![engine::pdf(&sheet, &ys).await?]);
        }
        let mut pages = vec![];
        for y in ys {
            pages.push(engine::png(&sheet, y).await?);
        }
        Ok(pages)
    })
    .await;
    let st = state(&app);
    st.sheets.lock().unwrap().retain(|k, _| !k.starts_with(&format!("{label}:")));
    let _ = sheet.destroy();
    match out {
        Ok(r) => r,
        Err(_) => Err("бланк не сформувався вчасно, спробуйте ще раз".into()),
    }
}

#[tauri::command]
pub fn sheet_ready(window: WebviewWindow, app: AppHandle) -> Res<()> {
    if !window.label().starts_with("sheet-") {
        return only(&window, "sheet");
    }
    if let Some(tx) = state(&app).sheets.lock().unwrap().remove(&format!("{}:ready", window.label())) {
        let _ = tx.send(Value::Null);
    }
    Ok(())
}

/// ys — де на сторінці починається кожен аркуш (px).
#[tauri::command]
pub fn sheet_drawn(window: WebviewWindow, app: AppHandle, ys: Vec<f64>) -> Res<()> {
    if !window.label().starts_with("sheet-") {
        return only(&window, "sheet");
    }
    if let Some(tx) = state(&app).sheets.lock().unwrap().remove(&format!("{}:drawn", window.label())) {
        let _ = tx.send(json!({ "ys": ys }));
    }
    Ok(())
}

/// Знімки рушієм Windows (WebView2) через протокол DevTools: PNG і справжній PDF з текстом.
#[cfg(windows)]
mod engine {
    use super::{Res, H, SCALE, W};
    use serde_json::{json, Value};
    use tauri::WebviewWindow;

    pub async fn prepare(sheet: &WebviewWindow) -> Res<()> {
        // Масштаб екрана Windows (125 %, 150 %) не має міняти розмір знімка: рівно 1588×2246 за SCALE = 2
        cdp(sheet, "Emulation.setDeviceMetricsOverride", json!({ "width": W, "height": H, "deviceScaleFactor": 1, "mobile": false })).await.map(|_| ())
    }
    pub async fn png(sheet: &WebviewWindow, y: f64) -> Res<String> {
        let r = cdp(sheet, "Page.captureScreenshot", json!({ "format": "png", "captureBeyondViewport": true, "clip": { "x": 0, "y": y, "width": W, "height": H, "scale": SCALE } })).await?;
        Ok(r["data"].as_str().unwrap_or_default().to_string())
    }
    pub async fn pdf(sheet: &WebviewWindow, _ys: &[f64]) -> Res<String> {
        let r = cdp(sheet, "Page.printToPDF", json!({ "printBackground": true, "preferCSSPageSize": true, "marginTop": 0, "marginBottom": 0, "marginLeft": 0, "marginRight": 0 })).await?;
        Ok(r["data"].as_str().unwrap_or_default().to_string())
    }

    async fn cdp(win: &WebviewWindow, method: &'static str, params: Value) -> Res<Value> {
        use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
        use windows::core::HSTRING;
        let (tx, rx) = tokio::sync::oneshot::channel::<Res<String>>();
        let params = params.to_string();
        win.with_webview(move |pw| unsafe {
            let tx = std::sync::Mutex::new(Some(tx));
            let send = move |r: Res<String>| {
                if let Some(tx) = tx.lock().unwrap().take() {
                    let _ = tx.send(r);
                }
            };
            let core = match pw.controller().CoreWebView2() {
                Ok(c) => c,
                Err(e) => return send(Err(e.to_string())),
            };
            let send2 = std::sync::Arc::new(std::sync::Mutex::new(Some(send)));
            let s3 = send2.clone();
            let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |res, json| {
                if let Some(f) = s3.lock().unwrap().take() {
                    f(res.map(|_| json).map_err(|e| e.to_string()));
                }
                Ok(())
            }));
            if let Err(e) = core.CallDevToolsProtocolMethod(&HSTRING::from(method), &HSTRING::from(params), &handler) {
                if let Some(f) = send2.lock().unwrap().take() {
                    f(Err(e.to_string()));
                }
            }
        })
        .map_err(|e| e.to_string())?;
        let text = rx.await.map_err(|_| "рушій не відповів".to_string())??;
        serde_json::from_str(&text).map_err(|e| e.to_string())
    }
}

/// macOS (WKWebView): аркуш прокручується на місце й знімається; PDF збирається з цих знімків.
#[cfg(target_os = "macos")]
mod engine {
    use super::{Res, H, SCALE, W};
    use base64::{engine::general_purpose::STANDARD as B64, Engine};
    use tauri::WebviewWindow;

    pub async fn prepare(_sheet: &WebviewWindow) -> Res<()> {
        Ok(())
    }
    pub async fn png(sheet: &WebviewWindow, y: f64) -> Res<String> {
        Ok(B64.encode(shot(sheet, y).await?))
    }
    pub async fn pdf(sheet: &WebviewWindow, ys: &[f64]) -> Res<String> {
        let mut pages = vec![];
        for &y in ys {
            pages.push(shot(sheet, y).await?);
        }
        Ok(B64.encode(super::pdf_of(&pages)?))
    }

    /// PNG рівно 1588×2246 одного аркуша, що починається з y.
    async fn shot(sheet: &WebviewWindow, y: f64) -> Res<Vec<u8>> {
        sheet.eval(format!("window.scrollTo(0, {y})")).map_err(|e| e.to_string())?;
        tokio::time::sleep(std::time::Duration::from_millis(150)).await;
        let (tx, rx) = tokio::sync::oneshot::channel::<Res<Vec<u8>>>();
        sheet
            .with_webview(move |pw| unsafe {
                use block2::RcBlock;
                use objc2::rc::Retained;
                use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
                use objc2_foundation::{NSDictionary, NSError, NSNumber, NSPoint, NSRect, NSSize};
                use objc2_web_kit::{WKSnapshotConfiguration, WKWebView};

                let tx = std::sync::Mutex::new(Some(tx));
                let view: &WKWebView = &*(pw.inner() as *const WKWebView);
                let mtm = objc2::MainThreadMarker::new_unchecked();
                let conf = WKSnapshotConfiguration::new(mtm);
                conf.setRect(NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(W, H)));
                conf.setSnapshotWidth(Some(&NSNumber::new_f64(W * SCALE)));
                let done = RcBlock::new(move |img: *mut NSImage, err: *mut NSError| {
                    let r = (|| -> Res<Vec<u8>> {
                        if !err.is_null() {
                            return Err((*err).localizedDescription().to_string());
                        }
                        let img = img.as_ref().ok_or("порожній знімок")?;
                        let tiff = img.TIFFRepresentation().ok_or("знімок без даних")?;
                        let rep: Retained<NSBitmapImageRep> = NSBitmapImageRep::imageRepWithData(&tiff).ok_or("знімок не читається")?;
                        let png = rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new()).ok_or("PNG не вийшов")?;
                        Ok(png.to_vec())
                    })();
                    if let Some(tx) = tx.lock().unwrap().take() {
                        let _ = tx.send(r);
                    }
                });
                view.takeSnapshotWithConfiguration_completionHandler(Some(&conf), &done);
            })
            .map_err(|e| e.to_string())?;
        let raw = rx.await.map_err(|_| "рушій не відповів".to_string())??;
        super::exact(&raw)
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod engine {
    use super::Res;
    use tauri::WebviewWindow;
    pub async fn prepare(_sheet: &WebviewWindow) -> Res<()> {
        Ok(())
    }
    pub async fn png(_sheet: &WebviewWindow, _y: f64) -> Res<String> {
        Err("PNG і PDF — лише у Windows і macOS".into())
    }
    pub async fn pdf(_sheet: &WebviewWindow, _ys: &[f64]) -> Res<String> {
        Err("PNG і PDF — лише у Windows і macOS".into())
    }
}

/// Знімок рівно 1588×2246: на Retina-екрані рушій дає вдвічі більше пікселів.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn exact(png: &[u8]) -> Res<Vec<u8>> {
    let (w, h) = ((W * SCALE) as u32, (H * SCALE) as u32);
    let img = image::load_from_memory_with_format(png, image::ImageFormat::Png).map_err(|e| e.to_string())?;
    if img.width() == w && img.height() == h {
        return Ok(png.to_vec());
    }
    let img = img.resize_exact(w, h, image::imageops::FilterType::Lanczos3);
    let mut out = std::io::Cursor::new(vec![]);
    img.write_to(&mut out, image::ImageFormat::Png).map_err(|e| e.to_string())?;
    Ok(out.into_inner())
}

/// PDF з аркушів-картинок (A4, по аркушу на сторінку): без рушія друку, лише стандартний формат.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn pdf_of(pages: &[Vec<u8>]) -> Res<Vec<u8>> {
    let mut out: Vec<u8> = b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n".to_vec();
    let mut offsets: Vec<usize> = vec![];
    let n = pages.len();
    // 1 — каталог, 2 — сторінки; далі на кожен аркуш: сторінка, вміст, зображення
    let page_id = |i: usize| 3 + i * 3;
    let obj = |out: &mut Vec<u8>, offsets: &mut Vec<usize>, body: &[u8]| {
        offsets.push(out.len());
        out.extend_from_slice(format!("{} 0 obj\n", offsets.len()).as_bytes());
        out.extend_from_slice(body);
        out.extend_from_slice(b"\nendobj\n");
    };
    obj(&mut out, &mut offsets, b"<< /Type /Catalog /Pages 2 0 R >>");
    let kids = (0..n).map(|i| format!("{} 0 R", page_id(i))).collect::<Vec<_>>().join(" ");
    obj(&mut out, &mut offsets, format!("<< /Type /Pages /Kids [{kids}] /Count {n} >>").as_bytes());
    for (i, png) in pages.iter().enumerate() {
        let img = image::load_from_memory_with_format(png, image::ImageFormat::Png).map_err(|e| e.to_string())?.to_rgb8();
        let (w, h) = img.dimensions();
        let data = miniz_oxide::deflate::compress_to_vec_zlib(img.as_raw(), 6);
        let (pw, ph) = (595.28, 841.89);
        obj(&mut out, &mut offsets, format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {pw} {ph}] /Resources << /XObject << /Im0 {} 0 R >> >> /Contents {} 0 R >>", page_id(i) + 2, page_id(i) + 1).as_bytes());
        let draw = format!("q {pw} 0 0 {ph} 0 0 cm /Im0 Do Q");
        obj(&mut out, &mut offsets, format!("<< /Length {} >>\nstream\n{draw}\nendstream", draw.len()).as_bytes());
        let mut body = format!("<< /Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length {} >>\nstream\n", data.len()).into_bytes();
        body.extend_from_slice(&data);
        body.extend_from_slice(b"\nendstream");
        obj(&mut out, &mut offsets, &body);
    }
    let xref = out.len();
    out.extend_from_slice(format!("xref\n0 {}\n0000000000 65535 f \n", offsets.len() + 1).as_bytes());
    for o in &offsets {
        out.extend_from_slice(format!("{o:010} 00000 n \n").as_bytes());
    }
    out.extend_from_slice(format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n", offsets.len() + 1).as_bytes());
    Ok(out)
}

#[cfg(test)]
mod tests {
    #[test]
    fn pdf_from_pages() {
        let img = image::RgbImage::from_pixel(1588, 2246, image::Rgb([255, 255, 255]));
        let mut png = std::io::Cursor::new(vec![]);
        image::DynamicImage::ImageRgb8(img).write_to(&mut png, image::ImageFormat::Png).unwrap();
        let png = png.into_inner();
        assert_eq!(super::exact(&png).unwrap().len(), png.len());
        let pdf = super::pdf_of(&[png.clone(), png]).unwrap();
        let text = String::from_utf8_lossy(&pdf);
        assert!(text.starts_with("%PDF-1.4"));
        assert!(text.contains("/Count 2"));
        assert!(text.ends_with("%%EOF\n"));
    }
}
