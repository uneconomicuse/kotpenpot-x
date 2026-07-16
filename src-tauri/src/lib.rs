use tauri::{Manager, Emitter, Window};
use tauri::tray::{TrayIconBuilder, TrayIconEvent};
use tauri::menu::{Menu, MenuItem};
use std::process::{Command, Stdio};
use std::io::{BufRead, BufReader};
use std::path::Path;

#[tauri::command]
fn select_file() -> Option<String> {
    let file = rfd::FileDialog::new()
        .add_filter("Penpot files", &["penpot"])
        .pick_file();
    file.map(|p| p.to_string_lossy().to_string())
}

fn find_script_path(app: &tauri::AppHandle) -> std::path::PathBuf {
    // 1. Try resolving via Tauri Resource directory (for packaged apps)
    if let Ok(resource_path) = app.path().resolve("penpot2pptx.py", tauri::path::BaseDirectory::Resource) {
        if resource_path.exists() {
            return resource_path;
        }
    }
    
    // 2. Try looking in parent directory (workspace root during dev, since cwd is src-tauri)
    let dev_path = std::path::PathBuf::from("../penpot2pptx.py");
    if dev_path.exists() {
        return dev_path;
    }

    // 3. Fallback to current directory
    std::path::PathBuf::from("penpot2pptx.py")
}

#[tauri::command]
fn run_conversion(window: Window, file_path: String) -> Result<(), String> {
    let handle = window.app_handle().clone();
    let script_path = find_script_path(&handle);
    std::thread::spawn(move || {
        // Run python penpot2pptx.py <file_path>
        let child = Command::new("python")
            .arg(script_path)
            .arg(&file_path)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn();

        match child {
            Ok(mut child) => {
                if let Some(stdout) = child.stdout.take() {
                    let reader = BufReader::new(stdout);
                    for line in reader.lines() {
                        if let Ok(line_content) = line {
                            let _ = handle.emit("conversion-stdout", line_content);
                        }
                    }
                }
                if let Some(stderr) = child.stderr.take() {
                    let reader = BufReader::new(stderr);
                    for line in reader.lines() {
                        if let Ok(line_content) = line {
                            let _ = handle.emit("conversion-stderr", line_content);
                        }
                    }
                }
                match child.wait() {
                    Ok(status) => {
                        let _ = handle.emit("conversion-finished", status.success());
                    }
                    Err(e) => {
                        let _ = handle.emit("conversion-error", e.to_string());
                    }
                }
            }
            Err(e) => {
                let _ = handle.emit("conversion-error", format!("Не удалось запустить Python: {}", e));
            }
        }
    });
    Ok(())
}

#[tauri::command]
fn open_folder(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    let dir = if p.is_dir() {
        p
    } else {
        p.parent().unwrap_or(Path::new("."))
    };
    open::that(dir).map_err(|e| e.to_string())
}

#[tauri::command]
fn close_app(window: Window, minimize_to_tray: bool) {
    if minimize_to_tray {
        let _ = window.hide();
    } else {
        let _ = window.close();
    }
}

#[tauri::command]
fn minimize_app(window: Window) {
    let _ = window.minimize();
}

#[tauri::command]
fn toggle_pet_window(app: tauri::AppHandle, show: bool) {
    if let Some(pet_window) = app.get_webview_window("pet") {
        if show {
            let _ = pet_window.show();
        } else {
            let _ = pet_window.hide();
        }
        let _ = app.emit("pet-toggle-changed", show);
    }
}

#[tauri::command]
fn show_main_window(app: tauri::AppHandle) {
    if let Some(main_window) = app.get_webview_window("main") {
        let _ = main_window.show();
        let _ = main_window.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_log::Builder::default().build())
        .setup(|app| {
            // Enable mouse events on the transparent pet window
            // (transparent windows on Windows may get WS_EX_TRANSPARENT by default,
            // causing ALL mouse events to pass through to the desktop below)
            if let Some(pet_window) = app.get_webview_window("pet") {
                let _ = pet_window.set_ignore_cursor_events(false);
            }

            // Build Tray Menu and Items
            let quit_i = MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?;
            let show_i = MenuItem::with_id(app, "show", "Открыть", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &quit_i])?;

            if let Some(icon) = app.default_window_icon().cloned() {
                let _tray = TrayIconBuilder::new()
                    .icon(icon)
                    .menu(&menu)
                    .on_menu_event(|app, event| {
                        match event.id.as_ref() {
                            "quit" => {
                                app.exit(0);
                            }
                            "show" => {
                                if let Some(window) = app.get_webview_window("main") {
                                    let _ = window.show();
                                    let _ = window.set_focus();
                                }
                            }
                            _ => {}
                        }
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click { .. } = event {
                            let app = tray.app_handle();
                            if let Some(window) = app.get_webview_window("main") {
                                let _ = window.show();
                                let _ = window.set_focus();
                            }
                        }
                    })
                    .build(app)?;
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            select_file,
            run_conversion,
            open_folder,
            close_app,
            minimize_app,
            toggle_pet_window,
            show_main_window
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
