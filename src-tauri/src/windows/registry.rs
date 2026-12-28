use std::path::PathBuf;

#[cfg(target_os = "windows")]
use crate::models::AudioDeviceInfo;

pub const DEFAULT_APO_INSTALL_DIR: &str = r"C:\Program Files\EqualizerAPO";

/// Discovers Equalizer APO's installation directory using 64-bit Windows registry view
/// (`KEY_WOW64_64KEY`) and standard fallback paths.
#[cfg(target_os = "windows")]
pub fn find_apo_install_dir() -> Option<PathBuf> {
    use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_64KEY};
    use winreg::RegKey;

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let flags = KEY_READ | KEY_WOW64_64KEY;
    if let Ok(key) = hklm.open_subkey_with_flags(r"SOFTWARE\EqualizerAPO", flags) {
        if let Ok(install_path) = key.get_value::<String, _>("InstallPath") {
            let p = PathBuf::from(install_path.trim());
            if p.exists() {
                return Some(p);
            }
        }
    }

    for candidate in [
        DEFAULT_APO_INSTALL_DIR,
        r"C:\Program Files (x86)\EqualizerAPO",
    ] {
        let p = PathBuf::from(candidate);
        if p.join("config").exists() {
            return Some(p);
        }
    }
    None
}

#[cfg(not(target_os = "windows"))]
pub fn find_apo_install_dir() -> Option<PathBuf> {
    None
}

/// Inspects Windows MMDevices registry keys (`KEY_WOW64_64KEY`) for Equalizer APO FxProperties
/// (SFX/EFX/LFX/GFX) and "Disable Enhancements" status on active render endpoints.
#[cfg(target_os = "windows")]
pub fn enumerate_registry_render_devices(
    default_device_id: Option<&str>,
    sample_rates: &std::collections::HashMap<String, u32>,
) -> Vec<AudioDeviceInfo> {
    use winreg::enums::{RegType, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_64KEY};
    use winreg::RegKey;

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let flags = KEY_READ | KEY_WOW64_64KEY;
    let Ok(render_key) = hklm.open_subkey_with_flags(
        r"SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Render",
        flags,
    ) else {
        return Vec::new();
    };

    const EQAPO_CLSID: &str = "{EACD2258-FCAC-4FF4-B36D-419E924A6D79}";
    const PROP_CONN_NAME: &str = "{a45c254e-df1c-4efd-8020-67d146a850e0},2";
    const PROP_DESC: &str = "{b3f8fa53-0004-438e-9003-51a46e139bfc},6";
    const PROP_DISABLE_ENH: &str = "{1da5d803-d492-4edd-8c23-e0c0ffee7f0e},5";

    let mut devices = Vec::new();

    for subkey_name in render_key.enum_keys().flatten() {
        let Ok(dev_key) = render_key.open_subkey_with_flags(&subkey_name, flags) else {
            continue;
        };
        let device_state: u32 = dev_key.get_value("DeviceState").unwrap_or(0);
        // DEVICE_STATE_ACTIVE == 1
        if device_state != 1 {
            continue;
        }

        let props = dev_key.open_subkey_with_flags("Properties", flags).ok();
        let conn_name = props
            .as_ref()
            .and_then(|k| k.get_value::<String, _>(PROP_CONN_NAME).ok())
            .unwrap_or_default();
        let desc = props
            .as_ref()
            .and_then(|k| k.get_value::<String, _>(PROP_DESC).ok())
            .unwrap_or_default();

        let friendly_name = match (conn_name.trim(), desc.trim()) {
            ("", "") => subkey_name.clone(),
            (c, "") => c.to_string(),
            ("", d) => d.to_string(),
            (c, d) => format!("{c} ({d})"),
        };

        let apo_selector = if !conn_name.trim().is_empty() && !desc.trim().is_empty() {
            format!("{} {}", conn_name.trim(), desc.trim())
        } else {
            friendly_name.clone()
        };

        let mut apo_installed = false;
        let mut apo_mode = "None".to_string();
        let mut enhancements_disabled = false;

        if let Ok(fx_key) = dev_key.open_subkey_with_flags("FxProperties", flags) {
            if let Ok(disabled_val) = fx_key.get_value::<u32, _>(PROP_DISABLE_ENH) {
                enhancements_disabled = disabled_val != 0;
            }
            for (val_name, reg_val) in fx_key.enum_values().flatten() {
                let text = match reg_val.vtype {
                    RegType::REG_SZ | RegType::REG_EXPAND_SZ | RegType::REG_MULTI_SZ => {
                        let u16s: Vec<u16> = reg_val
                            .bytes
                            .chunks_exact(2)
                            .map(|c| u16::from_le_bytes([c[0], c[1]]))
                            .collect();
                        String::from_utf16_lossy(&u16s)
                    }
                    _ => continue,
                };
                if text
                    .to_ascii_uppercase()
                    .contains(&EQAPO_CLSID.to_ascii_uppercase())
                {
                    apo_installed = true;
                    apo_mode = classify_apo_mode(&val_name).to_string();
                }
            }
        }

        let is_default = default_device_id
            .map(|id| endpoint_id_matches_guid(id, &subkey_name))
            .unwrap_or(false);
        let sample_rate = sample_rates
            .iter()
            .find(|(k, _)| endpoint_id_matches_guid(k, &subkey_name))
            .map(|(_, &sr)| sr);

        devices.push(AudioDeviceInfo {
            id: subkey_name,
            name: friendly_name,
            connection_name: conn_name,
            apo_selector,
            apo_installed,
            apo_mode,
            enhancements_disabled,
            is_active: true,
            is_default,
            sample_rate,
        });
    }

    devices.sort_by(|a, b| b.is_default.cmp(&a.is_default).then(a.name.cmp(&b.name)));
    devices
}

/// Extracts the endpoint GUID from a Windows Core Audio ID (e.g. `{0.0.0.00000000}.{guid}`)
/// and matches it case-insensitively against the MMDevices registry subkey GUID.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn endpoint_id_matches_guid(endpoint_id: &str, guid_subkey: &str) -> bool {
    let tail = endpoint_id.rsplit('.').next().unwrap_or(endpoint_id).trim();
    !tail.is_empty() && tail.eq_ignore_ascii_case(guid_subkey.trim())
}

/// Classifies an Equalizer APO FxProperties registry value suffix into `LFX/GFX` vs `SFX/EFX`
/// (including Windows 11 22H2+ composite multi-APO keys `,13`, `,14`, `,15`).
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn classify_apo_mode(val_name: &str) -> &'static str {
    let lower = val_name.trim().to_ascii_lowercase();
    if lower.ends_with(",1") || lower.ends_with(",2") {
        "LFX/GFX"
    } else {
        "SFX/EFX"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_core_audio_endpoint_guid_exactly() {
        assert!(endpoint_id_matches_guid(
            "{0.0.0.00000000}.{eacd2258-fcac-4ff4-b36d-419e924a6d79}",
            "{EACD2258-FCAC-4FF4-B36D-419E924A6D79}"
        ));
        assert!(!endpoint_id_matches_guid(
            "{0.0.0.00000000}.{eacd2258-fcac-4ff4-b36d-419e924a6d79}",
            "{eacd2258}"
        ));
    }

    #[test]
    fn classifies_lfx_gfx_and_sfx_efx_keys() {
        assert_eq!(
            classify_apo_mode("{d04e05a6-594b-4fb6-a80d-01af5eed7d1d},1"),
            "LFX/GFX"
        );
        assert_eq!(
            classify_apo_mode("{d04e05a6-594b-4fb6-a80d-01af5eed7d1d},2"),
            "LFX/GFX"
        );
        assert_eq!(
            classify_apo_mode("{d04e05a6-594b-4fb6-a80d-01af5eed7d1d},5"),
            "SFX/EFX"
        );
        assert_eq!(
            classify_apo_mode("{d04e05a6-594b-4fb6-a80d-01af5eed7d1d},13"),
            "SFX/EFX"
        );
    }
}
