fn main() {
    // Команди застосунку діють лише там, де їх дозволено (capabilities/*.json): вікно інтерфейсу не бачить команд ядра
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
        "call", "drag", "close_ready",
        "core_ready", "reply", "push", "lifecycle",
        "paths", "fs_read", "fs_write", "fs_exists", "fs_mkdir", "fs_rename", "fs_copy", "fs_remove", "fs_preload",
        "net", "secrets", "dialog_folder", "dialog_save", "dialog_open",
        "open_url", "open_path", "reveal", "has_protocol",
        "clip_text", "clip_png", "clip_files", "prepare_drag",
        "notify", "render", "sheet_ready", "sheet_drawn",
        "oauth_listen", "oauth_code", "oauth_stop", "install_update", "exit_app",
    ])))
    .expect("tauri build");
}
