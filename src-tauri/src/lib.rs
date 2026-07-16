use tauri::{Manager, Emitter, Window};
use tauri::tray::{TrayIconBuilder, TrayIconEvent};
use tauri::menu::{Menu, MenuItem};
use std::process::{Command, Stdio};
use std::io::{BufRead, BufReader};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

#[tauri::command]
fn select_file() -> Option<String> {
    let file = rfd::FileDialog::new()
        .add_filter("Penpot files", &["penpot"])
        .pick_file();
    file.map(|p| p.to_string_lossy().to_string())
}

fn find_script_path(app: &tauri::AppHandle) -> std::path::PathBuf {
    if let Ok(resource_path) = app.path().resolve("penpot2pptx.py", tauri::path::BaseDirectory::Resource) {
        if resource_path.exists() {
            return resource_path;
        }
    }
    let dev_path = std::path::PathBuf::from("../penpot2pptx.py");
    if dev_path.exists() {
        return dev_path;
    }
    std::path::PathBuf::from("penpot2pptx.py")
}

#[tauri::command]
fn run_conversion(window: Window, file_path: String) -> Result<(), String> {
    let handle = window.app_handle().clone();
    let script_path = find_script_path(&handle);
    std::thread::spawn(move || {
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
    let dir = if p.is_dir() { p } else { p.parent().unwrap_or(Path::new(".")) };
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
            // Start hit-test polling when pet becomes visible
            start_pet_polling(app, pet_window);
        } else {
            let _ = pet_window.hide();
        }
        let _ = app.emit("pet-toggle-changed", show);
    }
}

/// Spawns a thread that continuously checks if the cursor is over the pet window.
/// When the cursor is inside → setIgnoreCursorEvents(false) — window catches mouse.
/// When the cursor is outside → setIgnoreCursorEvents(true) — window is transparent to clicks.
///
/// This is the ONLY approach verified to work on Windows with Tauri v2 transparent
/// windows (see tauri2-transparent-through, tauri-clickthrough-demo on GitHub).
/// Win32 WS_EX_TRANSPARENT hacks don't work because WebView2 manages hit-test
/// at its own level, independently of the HWND extended styles.
fn start_pet_polling(app: tauri::AppHandle, pet_window: tauri::WebviewWindow) {
    static POLLING_ACTIVE: AtomicBool = AtomicBool::new(false);
    if POLLING_ACTIVE.swap(true, Ordering::SeqCst) {
        return; // Already polling
    }

    std::thread::spawn(move || {
        // Win32 FFI for cursor position and window rect polling
        #[cfg(target_os = "windows")]
        {
            // We only need a minimal Win32 FFI for polling — no window style hacks
            extern "system" {
                fn GetCursorPos(lpPoint: *mut Point) -> i32;
                fn GetWindowRect(hWnd: *mut std::ffi::c_void, lpRect: *mut Rect) -> i32;
                fn ScreenToClient(hWnd: *mut std::ffi::c_void, lpPoint: *mut Point) -> i32;
            }
            #[repr(C)]
            struct Point { x: i32, y: i32 }
            #[repr(C)]
            struct Rect { left: i32, top: i32, right: i32, bottom: i32 }

            // Resolve HWND once
            let hwnd = {   
                use raw_window_handle::HasWindowHandle;
                pet_window.window_handle().ok().and_then(|h| {
                    if let raw_window_handle::RawWindowHandle::Win32(wh) = h.as_ref() {
                        Some(wh.hwnd.get() as *mut std::ffi::c_void)
                    } else { None }
                })
            };

            let Some(hwnd) = hwnd else { 
                POLLING_ACTIVE.store(false, Ordering::SeqCst);
                return;
            };

            let mut was_inside = false;

            loop {
                // Re-check if pet is still visible (polling stops on hide)
                if !pet_window.is_visible().unwrap_or(false) {
                    POLLING_ACTIVE.store(false, Ordering::SeqCst);
                    break;
                }

                let mut cursor = Point { x: 0, y: 0 };
                let mut rect = Rect { left: 0, top: 0, right: 0, bottom: 0 };

                unsafe {
                    if GetCursorPos(&mut cursor) == 0 { 
                        std::thread::sleep(std::time::Duration::from_millis(50));
                        continue;
                    }
                    if GetWindowRect(hwnd, &mut rect) == 0 {
                        std::thread::sleep(std::time::Duration::from_millis(50));
                        continue; 
                    }
                }

                let inside = cursor.x >= rect.left 
                    && cursor.x < rect.right 
                    && cursor.y >= rect.top 
                    && cursor.y < rect.bottom;

                if inside != was_inside {
                    was_inside = inside;
                    // Tauri WebviewWindow methods must be called from the app thread.
                    // We use `app.run_on_main_thread` to safely toggle from this polling thread.
                    let app_clone = app.clone();
                    let _ = app_clone.run_on_main_thread(move || {
                        if let Some(pw) = app_clone.get_webview_window("pet") {
                            let _ = pw.set_ignore_cursor_events(!inside);
                        }
                    });
                }

                std::thread::sleep(std::time::Duration::from_millis(50));
            }
        }

        #[cfg(not(target_os = "windows"))]
        {
            POLLING_ACTIVE.store(false, Ordering::SeqCst);
        }
    });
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
            let quit_i = MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?;
            let show_i = MenuItem::with_id(app, "show", "Открыть", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &quit_i])?;

            if let Some(icon) = app.default_window_icon().cloned() {
                let _tray = TrayIconBuilder::new()
                    .icon(icon)
                    .menu(&menu)
                    .on_menu_event(|app, event| {
                        match event.id.as_ref() {
                            "quit" => app.exit(0),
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
