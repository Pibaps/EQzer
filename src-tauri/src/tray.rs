use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WindowEvent,
};

pub const TRAY_ID: &str = "eqzer-tray";

pub struct TrayState {
    pub close_to_tray: AtomicBool,
}

impl Default for TrayState {
    fn default() -> Self {
        Self {
            close_to_tray: AtomicBool::new(true),
        }
    }
}

pub fn restore_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn update_tray_tooltip(app: &AppHandle, enabled: bool, preset_name: &str) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let state_label = if enabled { "ON" } else { "BYPASSED" };
        let clean_name: String = preset_name
            .chars()
            .filter(|c| !c.is_control())
            .take(80)
            .collect();
        let display_name = if clean_name.trim().is_empty() {
            "Custom"
        } else {
            clean_name.trim()
        };
        let tooltip = format!("EQzer ({state_label}) — {display_name}");
        let _ = tray.set_tooltip(Some(&tooltip));
    }
}

pub fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let open_item = MenuItem::with_id(app, "show", "Open EQzer", true, None::<&str>)?;
    let toggle_item = MenuItem::with_id(app, "toggle-eq", "Toggle Master EQ", true, None::<&str>)?;
    let slot_a_item = MenuItem::with_id(app, "slot-a", "Switch to Slot A", true, None::<&str>)?;
    let slot_b_item = MenuItem::with_id(app, "slot-b", "Switch to Slot B", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit EQzer", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &open_item,
            &sep1,
            &toggle_item,
            &slot_a_item,
            &slot_b_item,
            &sep2,
            &quit_item,
        ],
    )?;

    let mut tray_builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("EQzer — Parametric Equalizer");
    if let Some(icon) = app.default_window_icon() {
        tray_builder = tray_builder.icon(icon.clone());
    }

    let _tray = tray_builder
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => restore_main_window(app),
            "toggle-eq" => {
                let _ = app.emit("eqzer://tray-toggle-eq", ());
            }
            "slot-a" => {
                let _ = app.emit("eqzer://tray-slot", "A");
            }
            "slot-b" => {
                let _ = app.emit("eqzer://tray-slot", "B");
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
                restore_main_window(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(())
}

pub fn handle_window_event(window: &tauri::Window, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        if let Some(state) = window.try_state::<TrayState>() {
            if state.close_to_tray.load(Ordering::Relaxed) {
                api.prevent_close();
                let _ = window.hide();
            }
        }
    }
}
