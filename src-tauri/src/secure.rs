//! Шифрування ключем облікового запису Windows (DPAPI): адреси вебхуків і вхід у бібліотеку.
//! Самі значення шифрує ядро (AES-256-GCM); тут лише ключі. Значення версій на Electron («v10») теж читаються.
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use tauri::{AppHandle, WebviewWindow};

use crate::{only, Res};

/// Ключі для ядра: key — власний ключ AES-256 застосунку (у файлі femida.key, зашифрованому DPAPI; створюється вперше),
/// legacy — ключ версій на Electron з Local State, щоб прочитати збережене ними. Ключі живуть лише в пам’яті ядра.
#[tauri::command(async)]
pub fn secrets(window: WebviewWindow, app: AppHandle) -> Res<serde_json::Value> {
    only(&window, "core")?;
    let dir = crate::host::data_dir(&app);
    let file = dir.join("femida.key");
    let key = match std::fs::read(&file) {
        Ok(raw) => match dpapi::unprotect(&raw) {
            Ok(k) if k.len() == 32 => k,
            // macOS: Зв’язку ключів зараз не відкрити (людина не дозволила) — не затираємо ключ, спробуємо наступного разу
            Err(e) if e.starts_with('!') => return Err(e[1..].to_string()),
            // Ключ іншого облікового запису Windows чи пошкоджений: відкладаємо його, а не затираємо
            _ => {
                let _ = std::fs::rename(&file, dir.join(format!("femida.key.broken-{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0))));
                new_key(&dir, &file)?
            }
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => new_key(&dir, &file)?,
        // Файл є, але зараз недоступний (антивірус, права): новий ключ зробив би збережене нечитабельним
        Err(e) => return Err(crate::host::io_err(e)),
    };
    Ok(serde_json::json!({ "key": B64.encode(key), "legacy": legacy_key(&app).map(|k| B64.encode(k)) }))
}

fn new_key(dir: &std::path::Path, file: &std::path::Path) -> Res<Vec<u8>> {
    let mut k = [0u8; 32];
    getrandom(&mut k)?;
    std::fs::create_dir_all(dir).map_err(crate::host::io_err)?;
    crate::host::write_atomic(file, &dpapi::protect(&k)?).map_err(crate::host::io_err)?;
    Ok(k.to_vec())
}

fn getrandom(buf: &mut [u8]) -> Res<()> {
    #[cfg(windows)]
    {
        use windows::Win32::Security::Cryptography::{BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG};
        unsafe { BCryptGenRandom(None, buf, BCRYPT_USE_SYSTEM_PREFERRED_RNG) }.ok().map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        use std::io::Read;
        std::fs::File::open("/dev/urandom").and_then(|mut f| f.read_exact(buf)).map_err(|e| e.to_string())
    }
}

/// Electron safeStorage на Windows: ключ AES лежить у Local State, сам зашифрований DPAPI.
fn legacy_key(app: &AppHandle) -> Option<Vec<u8>> {
    let state: serde_json::Value = serde_json::from_slice(&std::fs::read(crate::host::data_dir(app).join("Local State")).ok()?).ok()?;
    let enc = B64.decode(state["os_crypt"]["encrypted_key"].as_str()?).ok()?;
    dpapi::unprotect(enc.strip_prefix(b"DPAPI")?).ok().filter(|k| k.len() == 32)
}

#[cfg(windows)]
mod dpapi {
    use windows::Win32::Foundation::{HLOCAL, LocalFree};
    use windows::Win32::Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB};

    fn run(input: &[u8], encrypt: bool) -> Result<Vec<u8>, String> {
        let inp = CRYPT_INTEGER_BLOB { cbData: input.len() as u32, pbData: input.as_ptr() as *mut u8 };
        let mut out = CRYPT_INTEGER_BLOB::default();
        unsafe {
            if encrypt {
                CryptProtectData(&inp, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut out)
            } else {
                CryptUnprotectData(&inp, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut out)
            }
            .map_err(|e| e.to_string())?;
            let v = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
            let _ = LocalFree(Some(HLOCAL(out.pbData as *mut _)));
            Ok(v)
        }
    }
    pub fn protect(d: &[u8]) -> Result<Vec<u8>, String> {
        run(d, true)
    }
    pub fn unprotect(d: &[u8]) -> Result<Vec<u8>, String> {
        run(d, false)
    }
}

/// macOS: сам ключ лежить у Зв’язці ключів (Keychain) користувача, у femida.key — лише назва запису.
#[cfg(target_os = "macos")]
mod dpapi {
    use security_framework::passwords::{get_generic_password, set_generic_password};
    const SERVICE: &str = "ng.femida.app";
    const MARK: &[u8] = b"keychain:";

    pub fn protect(d: &[u8]) -> Result<Vec<u8>, String> {
        let mut id = [0u8; 8];
        super::getrandom(&mut id)?;
        let account = format!("femida.key.{}", id.iter().map(|b| format!("{b:02x}")).collect::<String>());
        set_generic_password(SERVICE, &account, d).map_err(|e| e.to_string())?;
        Ok([MARK, account.as_bytes()].concat())
    }
    pub fn unprotect(d: &[u8]) -> Result<Vec<u8>, String> {
        let account = std::str::from_utf8(d.strip_prefix(MARK).ok_or("не ключ macOS")?).map_err(|e| e.to_string())?;
        get_generic_password(SERVICE, account).map_err(|e| {
            // -25300 errSecItemNotFound: ключа справді немає; решта (відмова, заблоковано) — спробувати пізніше
            if e.code() == -25300 { e.to_string() } else { format!("!Немає доступу до Зв’язки ключів macOS: {e}") }
        })
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod dpapi {
    pub fn protect(_d: &[u8]) -> Result<Vec<u8>, String> {
        Err("лише Windows".into())
    }
    pub fn unprotect(_d: &[u8]) -> Result<Vec<u8>, String> {
        Err("лише Windows".into())
    }
}
