use std::fs;
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Manager, State};
use url::Url;

#[cfg(target_os = "windows")]
use crate::config::encoding::decode_apo_text_bytes;
#[cfg(target_os = "windows")]
use crate::config::include::{has_eqzer_include, is_config_dir_writable};
use crate::config::include::{install_include_in_dir, remove_include_in_dir};
use crate::config::validator::validate_eqzer_config;
use crate::config::writer::atomic_write_file;
use crate::error::AppError;
use crate::models::{ActionResult, ApoStatus};
use crate::tray::{update_tray_tooltip, TrayState};
use crate::windows::{audio_devices, elevation, registry};

const ALLOWED_URL_HOSTS: &[&str] = &["github.com", "sourceforge.net", "autoeq.app", "squig.link"];

fn sanitize_label(raw: &str) -> String {
    let clean: String = raw.chars().filter(|c| !c.is_control()).take(80).collect();
    let trimmed = clean.trim();
    if trimmed.is_empty() {
        "Custom".to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn validate_external_url(raw: &str) -> Result<Url, AppError> {
    let parsed =
        Url::parse(raw).map_err(|e| AppError::InvalidUrl(format!("Malformed URL: {e}")))?;
    if parsed.scheme() != "https" {
        return Err(AppError::InvalidUrl(
            "Only https:// URLs are permitted.".to_string(),
        ));
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(AppError::InvalidUrl(
            "Credentials/userinfo are not permitted in external URLs.".to_string(),
        ));
    }
    if parsed.port().is_some() {
        return Err(AppError::InvalidUrl(
            "Non-standard ports are not permitted in external URLs.".to_string(),
        ));
    }
    let host = parsed
        .host_str()
        .unwrap_or("")
        .trim_end_matches('.')
        .to_ascii_lowercase();
    let allowed = ALLOWED_URL_HOSTS
        .iter()
        .any(|h| host == *h || host.ends_with(&format!(".{h}")));
    if !allowed {
        return Err(AppError::InvalidUrl(format!(
            "Host '{host}' is not in the allowed external domains list."
        )));
    }
    Ok(parsed)
}

fn inspect_apo_status() -> ApoStatus {
    #[cfg(not(target_os = "windows"))]
    {
        ApoStatus {
            installed: false,
            install_path: registry::DEFAULT_APO_INSTALL_DIR.to_string(),
            config_path: format!(r"{}\config\eqzer.txt", registry::DEFAULT_APO_INSTALL_DIR),
            main_config_path: format!(r"{}\config\config.txt", registry::DEFAULT_APO_INSTALL_DIR),
            config_writable: false,
            eqzer_include_active: false,
            hooked: false,
            has_device_selector: false,
            apo_active_device_count: 0,
            devices: Vec::new(),
            detected_devices: Vec::new(),
            warnings: vec![
                "Equalizer APO is a Windows-only audio engine. Run EQzer on Windows 11 for live system EQ."
                    .to_string(),
            ],
            platform: "unsupported-os".to_string(),
            message: "Unsupported OS — EQzer live system EQ requires Windows 11.".to_string(),
        }
    }

    #[cfg(target_os = "windows")]
    {
        let (default_id, sample_rates) = audio_devices::query_core_audio_info();
        let devices =
            registry::enumerate_registry_render_devices(default_id.as_deref(), &sample_rates);
        let detected_devices: Vec<String> =
            devices.iter().map(|d| d.apo_selector.clone()).collect();
        let apo_active_device_count = devices.iter().filter(|d| d.apo_installed).count();

        let Some(install_dir) = registry::find_apo_install_dir() else {
            return ApoStatus {
                installed: false,
                install_path: registry::DEFAULT_APO_INSTALL_DIR.to_string(),
                config_path: format!(r"{}\config\eqzer.txt", registry::DEFAULT_APO_INSTALL_DIR),
                main_config_path: format!(
                    r"{}\config\config.txt",
                    registry::DEFAULT_APO_INSTALL_DIR
                ),
                config_writable: false,
                eqzer_include_active: false,
                hooked: false,
                has_device_selector: false,
                apo_active_device_count,
                devices,
                detected_devices,
                warnings: vec!["Equalizer APO is not installed yet.".to_string()],
                platform: "windows".to_string(),
                message: "Install the bundled Windows audio engine to enable live system EQ."
                    .to_string(),
            };
        };

        let config_dir = install_dir.join("config");
        let eqzer_path = config_dir.join("eqzer.txt");
        let main_cfg_path = config_dir.join("config.txt");
        let has_device_selector = install_dir.join("DeviceSelector.exe").exists()
            || install_dir.join("Configurator.exe").exists();
        let config_writable = is_config_dir_writable(&config_dir);

        let eqzer_include_active = fs::read(&main_cfg_path)
            .ok()
            .map(|b| has_eqzer_include(&decode_apo_text_bytes(&b)))
            .unwrap_or(false);

        let mut warnings = Vec::new();
        if !config_writable {
            warnings.push(
                "Equalizer APO config folder is read-only. Click Repair Folder Permissions."
                    .to_string(),
            );
        }
        if !eqzer_include_active {
            warnings.push("EQzer is not linked in config.txt yet.".to_string());
        }
        if apo_active_device_count == 0 {
            warnings
                .push("No Windows audio output device has Equalizer APO enabled yet.".to_string());
        }
        if devices
            .iter()
            .any(|d| d.apo_installed && d.enhancements_disabled)
        {
            warnings.push(
                "Audio Enhancements are disabled in Windows Sound Settings on an active device."
                    .to_string(),
            );
        }

        let hooked = eqzer_include_active && apo_active_device_count > 0;
        let message = if warnings.is_empty() {
            format!(
                "Connected and active on {apo_active_device_count} Windows audio output device(s)."
            )
        } else {
            warnings[0].clone()
        };

        ApoStatus {
            installed: true,
            install_path: install_dir.to_string_lossy().into_owned(),
            config_path: eqzer_path.to_string_lossy().into_owned(),
            main_config_path: main_cfg_path.to_string_lossy().into_owned(),
            config_writable,
            eqzer_include_active,
            hooked,
            has_device_selector,
            apo_active_device_count,
            devices,
            detected_devices,
            warnings,
            platform: "windows".to_string(),
            message,
        }
    }
}

fn require_config_dir() -> Result<PathBuf, AppError> {
    let install_dir = registry::find_apo_install_dir().ok_or_else(|| {
        AppError::ApoNotInstalled(
            "Equalizer APO installation directory was not found on this PC.".to_string(),
        )
    })?;
    let cfg_dir = install_dir.join("config");
    if !cfg_dir.exists() {
        return Err(AppError::ApoNotInstalled(format!(
            "Equalizer APO config folder not found at {}",
            cfg_dir.display()
        )));
    }
    Ok(cfg_dir)
}

#[tauri::command]
pub async fn get_apo_status() -> Result<ApoStatus, AppError> {
    tauri::async_runtime::spawn_blocking(inspect_apo_status)
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))
}

#[tauri::command]
pub async fn apply_apo_config(
    app: AppHandle,
    config_content: String,
    enabled: bool,
    preset_name: String,
) -> Result<ActionResult, AppError> {
    validate_eqzer_config(&config_content)?;
    let safe_preset_name = sanitize_label(&preset_name);
    let safe_preset_for_log = safe_preset_name.clone();

    let result = tauri::async_runtime::spawn_blocking(move || -> Result<ActionResult, AppError> {
        let cfg_dir = require_config_dir()?;
        let eqzer_path = cfg_dir.join("eqzer.txt");
        atomic_write_file(&eqzer_path, &config_content)?;
        log::info!(
            "Synced eqzer.txt (enabled={enabled}, preset={safe_preset_for_log}, bytes={})",
            config_content.len()
        );
        Ok(ActionResult::ok(if enabled {
            format!("Synced ({safe_preset_for_log})")
        } else {
            "Bypassed (OFF)".to_string()
        }))
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))??;

    // Update tray tooltip only after eqzer.txt write succeeded
    update_tray_tooltip(&app, enabled, &safe_preset_name);
    Ok(result)
}

#[tauri::command]
pub async fn install_apo_include() -> Result<ActionResult, AppError> {
    tauri::async_runtime::spawn_blocking(|| {
        let cfg_dir = require_config_dir()?;
        let msg = install_include_in_dir(&cfg_dir)?;
        log::info!("{msg}");
        Ok(ActionResult::ok(msg))
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn remove_apo_include() -> Result<ActionResult, AppError> {
    tauri::async_runtime::spawn_blocking(|| {
        let cfg_dir = require_config_dir()?;
        let msg = remove_include_in_dir(&cfg_dir)?;
        log::info!("{msg}");
        Ok(ActionResult::ok(msg))
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn install_apo_engine(app: AppHandle) -> Result<ActionResult, AppError> {
    let res_dir = app.path().resource_dir().ok();
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(target_os = "windows")]
        {
            let Some(dir) = res_dir else {
                return Err(AppError::Io("Resource directory unavailable.".to_string()));
            };
            let installer = dir.join("resources").join("EqualizerAPO-Setup.exe");
            let fallback = dir.join("EqualizerAPO-Setup.exe");
            let target = if installer.exists() {
                installer
            } else if fallback.exists() {
                fallback
            } else {
                return Err(AppError::Io(
                    "Bundled EqualizerAPO-Setup.exe was not found in app resources.".to_string(),
                ));
            };
            std::process::Command::new(&target)
                .spawn()
                .map_err(AppError::from)?;
            log::info!("Launched bundled Equalizer APO installer: {}", target.display());
            Ok(ActionResult::ok(
                "Launched bundled Equalizer APO installer. Follow the prompts to select your audio devices.",
            ))
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = res_dir;
            Err(AppError::UnsupportedOs(
                "Bundled audio engine installer is Windows 11 only.".to_string(),
            ))
        }
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn open_apo_configurator() -> Result<ActionResult, AppError> {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(target_os = "windows")]
        {
            let install_dir = registry::find_apo_install_dir().ok_or_else(|| {
                AppError::ApoNotInstalled("Equalizer APO is not installed.".to_string())
            })?;
            let selector = install_dir.join("DeviceSelector.exe");
            let legacy = install_dir.join("Configurator.exe");
            let target = if selector.exists() {
                selector
            } else if legacy.exists() {
                legacy
            } else {
                return Err(AppError::Io(
                    "DeviceSelector.exe was not found in Equalizer APO directory.".to_string(),
                ));
            };
            std::process::Command::new(&target)
                .spawn()
                .map_err(AppError::from)?;
            Ok(ActionResult::ok("Opened Equalizer APO Device Selector."))
        }
        #[cfg(not(target_os = "windows"))]
        {
            Err(AppError::UnsupportedOs(
                "Device Selector is Windows 11 only.".to_string(),
            ))
        }
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn fix_apo_permissions() -> Result<ActionResult, AppError> {
    tauri::async_runtime::spawn_blocking(|| {
        let cfg_dir = require_config_dir()?;
        let msg = elevation::fix_permissions_for_dir(&cfg_dir)?;
        log::info!("{msg}");
        Ok(ActionResult::ok(msg))
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn restart_audio_service() -> Result<ActionResult, AppError> {
    tauri::async_runtime::spawn_blocking(|| {
        let msg = elevation::restart_windows_audio()?;
        log::info!("{msg}");
        Ok(ActionResult::ok(msg))
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn open_sound_settings() -> Result<ActionResult, AppError> {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(target_os = "windows")]
        {
            open::that("ms-settings:sound").map_err(|e| AppError::Io(e.to_string()))?;
            Ok(ActionResult::ok("Opened Windows Sound Settings."))
        }
        #[cfg(not(target_os = "windows"))]
        {
            Err(AppError::UnsupportedOs(
                "Windows Sound Settings is Windows 11 only.".to_string(),
            ))
        }
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn open_url(url: String) -> Result<(), AppError> {
    let validated = validate_external_url(&url)?;
    tauri::async_runtime::spawn_blocking(move || {
        open::that(validated.as_str()).map_err(|e| AppError::Io(e.to_string()))
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub fn set_close_to_tray(enabled: bool, state: State<'_, TrayState>) -> ActionResult {
    state.close_to_tray.store(enabled, Ordering::Relaxed);
    ActionResult::ok(if enabled {
        "Close to System Tray enabled."
    } else {
        "Close to System Tray disabled."
    })
}

#[tauri::command]
pub fn get_autostart(app: AppHandle) -> Result<bool, AppError> {
    use tauri_plugin_autostart::ManagerExt;
    app.autolaunch()
        .is_enabled()
        .map_err(|e| AppError::Internal(format!("Autostart query failed: {e}")))
}

#[tauri::command]
pub fn set_autostart(app: AppHandle, enabled: bool) -> Result<ActionResult, AppError> {
    use tauri_plugin_autostart::ManagerExt;
    let mgr = app.autolaunch();
    let res = if enabled { mgr.enable() } else { mgr.disable() };
    res.map_err(|e| AppError::Internal(format!("Autostart update failed: {e}")))?;
    Ok(ActionResult::ok(if enabled {
        "EQzer will start minimized with Windows."
    } else {
        "Removed EQzer from Windows startup."
    }))
}

#[tauri::command]
pub async fn get_foreground_process() -> Result<Option<String>, AppError> {
    tauri::async_runtime::spawn_blocking(audio_devices::get_foreground_process_name)
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))
}

#[tauri::command]
pub async fn export_diagnostic_logs(app: AppHandle) -> Result<ActionResult, AppError> {
    let log_dir = app
        .path()
        .app_log_dir()
        .map_err(|e| AppError::Io(format!("Unable to resolve log directory: {e}")))?;
    tauri::async_runtime::spawn_blocking(move || {
        fs::create_dir_all(&log_dir)?;
        open::that(&log_dir).map_err(|e| AppError::Io(e.to_string()))?;
        Ok(ActionResult::ok(format!(
            "Opened diagnostic logs folder: {}",
            log_dir.display()
        )))
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_external_urls_against_allowlist() {
        assert!(validate_external_url("https://github.com/Pibaps/EQzer").is_ok());
        assert!(validate_external_url("https://autoeq.app/").is_ok());
        assert!(validate_external_url("http://github.com/Pibaps/EQzer").is_err());
        assert!(validate_external_url("https://evil.example.com/payload").is_err());
        assert!(validate_external_url("file:///C:/Windows/System32/cmd.exe").is_err());
        assert!(validate_external_url("https://evil:pass@github.com/Pibaps/EQzer").is_err());
        assert!(validate_external_url("https://github.com:8443/Pibaps/EQzer").is_err());
        assert!(validate_external_url("https://evilgithub.com/Pibaps/EQzer").is_err());
    }

    #[test]
    fn sanitizes_preset_labels_for_logs_and_tooltips() {
        assert_eq!(sanitize_label("Studio\r\nInjected"), "StudioInjected");
        assert_eq!(sanitize_label("   "), "Custom");
        assert_eq!(sanitize_label(&"A".repeat(120)).len(), 80);
    }
}
