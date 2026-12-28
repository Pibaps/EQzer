#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod config;
mod error;
mod models;
mod tray;
mod windows;

use tauri::Manager;
use tauri_plugin_autostart::MacosLauncher;

fn main() {
    // Handle self-elevated Win32 helper invocations (--elevated-helper) before starting GUI
    if let Some(code) = windows::elevation::maybe_run_elevated_helper() {
        std::process::exit(code);
    }

    let start_minimized = std::env::args().any(|a| a == "--minimized");

    tauri::Builder::default()
        .manage(tray::TrayState::default())
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tray::restore_main_window(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .setup(move |app| {
            tray::setup_tray(app)?;
            if start_minimized {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
                }
            }
            log::info!("EQzer v{} initialized", app.package_info().version);
            Ok(())
        })
        .on_window_event(tray::handle_window_event)
        .invoke_handler(tauri::generate_handler![
            commands::get_apo_status,
            commands::apply_apo_config,
            commands::install_apo_include,
            commands::remove_apo_include,
            commands::install_apo_engine,
            commands::open_apo_configurator,
            commands::fix_apo_permissions,
            commands::restart_audio_service,
            commands::open_sound_settings,
            commands::open_url,
            commands::set_close_to_tray,
            commands::get_autostart,
            commands::set_autostart,
            commands::get_foreground_process,
            commands::export_diagnostic_logs,
        ])
        .run(tauri::generate_context!())
        .expect("error while running EQzer");
}
