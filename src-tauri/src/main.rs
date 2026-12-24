#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod apo;

use apo::{ActionResult, ApoStatus};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager,
};

#[tauri::command]
fn get_apo_status() -> ApoStatus {
    apo::get_status()
}

#[tauri::command]
fn apply_apo_config(config_content: String, _enabled: bool, _preset_name: String) -> ActionResult {
    apo::write_eqzer_config(&config_content)
}

#[tauri::command]
fn install_apo_include() -> ActionResult {
    apo::install_include()
}

#[tauri::command]
fn remove_apo_include() -> ActionResult {
    apo::remove_include()
}

#[tauri::command]
fn install_apo_engine(app: tauri::AppHandle) -> ActionResult {
    let res_dir = app.path().resource_dir().ok();
    apo::launch_bundled_installer(res_dir)
}

#[tauri::command]
fn open_apo_configurator() -> ActionResult {
    apo::open_configurator()
}

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Only https:// URLs are allowed".to_string());
    }
    open::that(url).map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let show_item = MenuItem::with_id(app, "show", "Open EQzer", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("EQzer — Windows 11 Equalizer");
            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _tray = tray_builder
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                })
                .build(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_apo_status,
            apply_apo_config,
            install_apo_include,
            remove_apo_include,
            install_apo_engine,
            open_apo_configurator,
            open_url
        ])
        .run(tauri::generate_context!())
        .expect("error while running EQzer");
}
