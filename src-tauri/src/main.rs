#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod apo;

use apo::{ActionResult, ApoStatus};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager,
};

#[tauri::command]
async fn get_apo_status() -> Result<ApoStatus, String> {
    tauri::async_runtime::spawn_blocking(apo::get_status)
        .await
        .map_err(|e| format!("Failed to inspect APO status: {e}"))
}

#[tauri::command]
async fn apply_apo_config(
    config_content: String,
    _enabled: bool,
    _preset_name: String,
) -> Result<ActionResult, String> {
    tauri::async_runtime::spawn_blocking(move || apo::write_eqzer_config(&config_content))
        .await
        .map_err(|e| format!("Failed to write eqzer.txt: {e}"))
}

#[tauri::command]
async fn install_apo_include() -> Result<ActionResult, String> {
    tauri::async_runtime::spawn_blocking(apo::install_include)
        .await
        .map_err(|e| format!("Failed to install Include line: {e}"))
}

#[tauri::command]
async fn remove_apo_include() -> Result<ActionResult, String> {
    tauri::async_runtime::spawn_blocking(apo::remove_include)
        .await
        .map_err(|e| format!("Failed to remove Include line: {e}"))
}

#[tauri::command]
async fn install_apo_engine(app: tauri::AppHandle) -> Result<ActionResult, String> {
    let res_dir = app.path().resource_dir().ok();
    tauri::async_runtime::spawn_blocking(move || apo::launch_bundled_installer(res_dir))
        .await
        .map_err(|e| format!("Failed to launch bundled installer: {e}"))
}

#[tauri::command]
async fn open_apo_configurator() -> Result<ActionResult, String> {
    tauri::async_runtime::spawn_blocking(apo::open_configurator)
        .await
        .map_err(|e| format!("Failed to open Device Selector: {e}"))
}

#[tauri::command]
async fn fix_apo_permissions() -> Result<ActionResult, String> {
    tauri::async_runtime::spawn_blocking(apo::fix_permissions)
        .await
        .map_err(|e| format!("Failed to update permissions: {e}"))
}

#[tauri::command]
async fn restart_audio_service() -> Result<ActionResult, String> {
    tauri::async_runtime::spawn_blocking(apo::restart_audio_service)
        .await
        .map_err(|e| format!("Failed to restart Windows Audio service: {e}"))
}

#[tauri::command]
async fn open_sound_settings() -> Result<ActionResult, String> {
    tauri::async_runtime::spawn_blocking(apo::open_sound_settings)
        .await
        .map_err(|e| format!("Failed to open Sound Settings: {e}"))
}

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Only https:// URLs are allowed".to_string());
    }
    open::that(url).map_err(|e| e.to_string())
}

fn restore_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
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
                    "show" => restore_main_window(app),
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
                        restore_main_window(tray.app_handle());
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
            fix_apo_permissions,
            restart_audio_service,
            open_sound_settings,
            open_url
        ])
        .run(tauri::generate_context!())
        .expect("error while running EQzer");
}
