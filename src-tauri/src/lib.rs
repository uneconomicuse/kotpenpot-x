use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{DragDropEvent, Emitter, Manager, Window, WindowEvent};
use tauri_plugin_shell::{process::CommandEvent, ShellExt};

const PET_WINDOW_SIZE: i32 = 128;

struct AppSettings {
    minimize_to_tray: AtomicBool,
    is_quitting: AtomicBool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            minimize_to_tray: AtomicBool::new(true),
            is_quitting: AtomicBool::new(false),
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
enum CloseAction {
    HideMainWindow,
    ExitApplication,
}

fn close_action(minimize_to_tray: bool) -> CloseAction {
    if minimize_to_tray {
        CloseAction::HideMainWindow
    } else {
        CloseAction::ExitApplication
    }
}

fn should_intercept_main_close(is_quitting: bool) -> bool {
    !is_quitting
}

fn should_show_main_on_tray_click(button: MouseButton, state: MouseButtonState) -> bool {
    button == MouseButton::Left && state == MouseButtonState::Up
}

fn request_application_exit(app: &tauri::AppHandle) {
    app.state::<AppSettings>()
        .is_quitting
        .store(true, Ordering::Release);
    app.exit(0);
}

#[derive(serde::Serialize)]
struct PetBounds {
    min_x: i32,
    max_x: i32,
    min_y: i32,
    max_y: i32,
}

#[derive(serde::Serialize)]
struct PetPosition {
    x: i32,
    y: i32,
}

#[tauri::command]
fn select_file() -> Option<String> {
    rfd::FileDialog::new()
        .add_filter("Penpot files", &["penpot"])
        .pick_file()
        .map(|path| path.to_string_lossy().to_string())
}

fn send_pet_file_to_main(app: tauri::AppHandle, file_path: String) -> Result<(), String> {
    let is_penpot = Path::new(&file_path)
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("penpot"));

    if !is_penpot {
        return Err("Поддерживаются только файлы с расширением .penpot".to_string());
    }

    show_main_window(app.clone())?;
    app.emit_to("main", "file-dropped-from-pet", file_path)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn select_pet_file(app: tauri::AppHandle) -> Result<(), String> {
    let Some(path) = rfd::FileDialog::new()
        .add_filter("Penpot files", &["penpot"])
        .pick_file()
    else {
        return Ok(());
    };

    send_pet_file_to_main(app, path.to_string_lossy().to_string())
}

#[tauri::command]
fn run_conversion(window: Window, file_path: String) -> Result<(), String> {
    let app = window.app_handle().clone();

    std::thread::spawn(move || {
        let command = match app.shell().sidecar("penpot2pptx") {
            Ok(command) => command.args([file_path]),
            Err(error) => {
                if let Err(emit_error) = app.emit(
                    "conversion-error",
                    format!("Не удалось подготовить встроенный конвертер: {error}"),
                ) {
                    eprintln!("Не удалось передать ошибку запуска sidecar: {emit_error}");
                }
                return;
            }
        };

        match command.spawn() {
            Ok((mut receiver, _child)) => while let Some(event) = receiver.blocking_recv() {
                match event {
                    CommandEvent::Stdout(bytes) => emit_conversion_output(&app, "conversion-stdout", bytes),
                    CommandEvent::Stderr(bytes) => emit_conversion_output(&app, "conversion-stderr", bytes),
                    CommandEvent::Terminated(payload) => {
                        if let Err(error) = app.emit("conversion-finished", payload.code == Some(0)) {
                            eprintln!("Не удалось передать результат конвертации: {error}");
                        }
                    }
                    _ => {}
                }
            },
            Err(error) => {
                if let Err(emit_error) = app.emit(
                    "conversion-error",
                    format!("Не удалось запустить встроенный конвертер: {error}"),
                ) {
                    eprintln!("Не удалось передать ошибку запуска sidecar: {emit_error}");
                }
            }
        }
    });

    Ok(())
}

fn emit_conversion_output(app: &tauri::AppHandle, event: &str, bytes: Vec<u8>) {
    let output = String::from_utf8_lossy(&bytes);
    for line in output.lines() {
        if let Err(error) = app.emit(event, line) {
            eprintln!("Не удалось передать вывод конвертации: {error}");
        }
    }
}

#[tauri::command]
fn open_folder(path: String) -> Result<(), String> {
    let path = Path::new(&path);
    let directory = if path.is_dir() {
        path
    } else {
        path.parent().unwrap_or(Path::new("."))
    };
    open::that(directory).map_err(|error| error.to_string())
}

#[tauri::command]
fn set_minimize_to_tray(
    settings: tauri::State<AppSettings>,
    enabled: bool,
) -> Result<(), String> {
    settings.minimize_to_tray.store(enabled, Ordering::Release);
    Ok(())
}

fn close_main_window(app: &tauri::AppHandle, minimize_to_tray: bool) -> Result<(), String> {
    match close_action(minimize_to_tray) {
        CloseAction::HideMainWindow => {
            let main_window = app
                .get_webview_window("main")
                .ok_or_else(|| "Не найдено главное окно приложения".to_string())?;
            main_window
                .hide()
                .map_err(|error| format!("Не удалось свернуть приложение в трей: {error}"))
        }
        CloseAction::ExitApplication => {
            request_application_exit(app);
            Ok(())
        }
    }
}

#[tauri::command]
fn close_app(
    app: tauri::AppHandle,
    settings: tauri::State<AppSettings>,
    minimize_to_tray: bool,
) -> Result<(), String> {
    settings
        .minimize_to_tray
        .store(minimize_to_tray, Ordering::Release);
    close_main_window(&app, minimize_to_tray)
}

#[tauri::command]
fn minimize_app(window: Window) -> Result<(), String> {
    window
        .minimize()
        .map_err(|error| format!("Не удалось свернуть окно: {error}"))
}

#[tauri::command]
fn toggle_pet_window(app: tauri::AppHandle, show: bool) -> Result<(), String> {
    let pet_window = app
        .get_webview_window("pet")
        .ok_or_else(|| "Окно пета не найдено".to_string())?;

    if show {
        pet_window
            .show()
            .map_err(|error| format!("Не удалось показать пета: {error}"))?;
    } else {
        pet_window
            .hide()
            .map_err(|error| format!("Не удалось скрыть пета: {error}"))?;
    }

    app.emit("pet-toggle-changed", show)
        .map_err(|error| format!("Не удалось обновить состояние пета: {error}"))
}

#[tauri::command]
fn set_pet_walking(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    app.emit("pet-walking-changed", enabled)
        .map_err(|error| format!("Не удалось обновить режим прогулки пета: {error}"))
}

fn pet_bounds(app: &tauri::AppHandle) -> Result<PetBounds, String> {
    let pet_window = app
        .get_webview_window("pet")
        .ok_or_else(|| "Окно пета не найдено".to_string())?;
    let monitor = pet_window
        .current_monitor()
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "Не удалось определить экран пета".to_string())?;
    let work_area = monitor.work_area();
    let min_x = work_area.position.x;
    let min_y = work_area.position.y;

    Ok(PetBounds {
        min_x,
        max_x: (min_x + work_area.size.width as i32 - PET_WINDOW_SIZE).max(min_x),
        min_y,
        max_y: (min_y + work_area.size.height as i32 - PET_WINDOW_SIZE).max(min_y),
    })
}

#[tauri::command]
fn get_pet_bounds(app: tauri::AppHandle) -> Result<PetBounds, String> {
    pet_bounds(&app)
}

#[tauri::command]
fn move_pet(app: tauri::AppHandle, x: i32, y: i32) -> Result<PetPosition, String> {
    let bounds = pet_bounds(&app)?;
    let position = PetPosition {
        x: x.clamp(bounds.min_x, bounds.max_x),
        y: y.clamp(bounds.min_y, bounds.max_y),
    };
    let pet_window = app
        .get_webview_window("pet")
        .ok_or_else(|| "Окно пета не найдено".to_string())?;

    pet_window
        .set_position(tauri::PhysicalPosition::new(position.x, position.y))
        .map_err(|error| error.to_string())?;

    Ok(position)
}

#[tauri::command]
fn show_main_window(app: tauri::AppHandle) -> Result<(), String> {
    let main_window = app
        .get_webview_window("main")
        .ok_or_else(|| "Не найдено главное окно приложения".to_string())?;
    main_window
        .show()
        .map_err(|error| format!("Не удалось показать главное окно: {error}"))?;
    main_window
        .set_focus()
        .map_err(|error| format!("Не удалось активировать главное окно: {error}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppSettings::default())
        .plugin(tauri_plugin_log::Builder::default().build())
        .plugin(tauri_plugin_shell::init())
        // Handle external files in the native runtime. WebView drag events are
        // unreliable on Windows for this frameless window, but this event is
        // raised before any frontend event listener is involved.
        .on_window_event(|window, event| {
            match event {
                WindowEvent::CloseRequested { api, .. } if window.label() == "main" => {
                    if !should_intercept_main_close(
                        window
                            .state::<AppSettings>()
                            .is_quitting
                            .load(Ordering::Acquire),
                    ) {
                        return;
                    }

                    api.prevent_close();
                    let minimize_to_tray = window
                        .state::<AppSettings>()
                        .minimize_to_tray
                        .load(Ordering::Acquire);
                    if let Err(error) = close_main_window(window.app_handle(), minimize_to_tray) {
                        eprintln!("Не удалось обработать закрытие главного окна: {error}");
                    }
                }
                WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. })
                    if window.label() == "main" =>
                {
                    let Some(path) = paths.iter().find(|path| {
                        path.extension()
                            .is_some_and(|extension| extension.eq_ignore_ascii_case("penpot"))
                    }) else {
                        return;
                    };

                    if let Err(error) = window.app_handle().emit_to(
                        "main",
                        "file-dropped-in-main",
                        path.to_string_lossy().to_string(),
                    ) {
                        eprintln!("Не удалось передать файл в главное окно: {error}");
                    }
                }
                _ => {}
            }
        })
        .setup(|app| {
            let quit_item = MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?;
            let show_item = MenuItem::with_id(app, "show", "Открыть", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            if let Some(icon) = app.default_window_icon().cloned() {
                TrayIconBuilder::new()
                    .icon(icon)
                    .menu(&menu)
                    .show_menu_on_left_click(false)
                    .on_menu_event(|app, event| match event.id.as_ref() {
                        "quit" => request_application_exit(app),
                        "show" => {
                            if let Err(error) = show_main_window(app.clone()) {
                                eprintln!("Не удалось открыть главное окно из трея: {error}");
                            }
                        }
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button,
                            button_state,
                            ..
                        } = event
                        {
                            if should_show_main_on_tray_click(button, button_state) {
                                if let Err(error) = show_main_window(tray.app_handle().clone()) {
                                    eprintln!("Не удалось открыть главное окно по клику на трей: {error}");
                                }
                            }
                        }
                    })
                    .build(app)?;
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            select_file,
            select_pet_file,
            run_conversion,
            open_folder,
            close_app,
            set_minimize_to_tray,
            minimize_app,
            toggle_pet_window,
            set_pet_walking,
            get_pet_bounds,
            move_pet,
            show_main_window
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::{
        close_action, should_intercept_main_close, should_show_main_on_tray_click, CloseAction,
        MouseButton, MouseButtonState,
    };

    #[test]
    fn closing_without_tray_mode_exits_the_whole_application() {
        assert_eq!(close_action(false), CloseAction::ExitApplication);
    }

    #[test]
    fn closing_with_tray_mode_hides_only_the_main_window() {
        assert_eq!(close_action(true), CloseAction::HideMainWindow);
    }

    #[test]
    fn explicit_exit_is_never_intercepted_as_a_tray_minimize() {
        assert!(!should_intercept_main_close(true));
        assert!(should_intercept_main_close(false));
    }

    #[test]
    fn right_click_is_reserved_for_the_native_tray_menu() {
        assert!(!should_show_main_on_tray_click(
            MouseButton::Right,
            MouseButtonState::Up,
        ));
        assert!(!should_show_main_on_tray_click(
            MouseButton::Left,
            MouseButtonState::Down,
        ));
        assert!(should_show_main_on_tray_click(
            MouseButton::Left,
            MouseButtonState::Up,
        ));
    }
}
