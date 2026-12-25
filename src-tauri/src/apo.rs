use serde::Serialize;
use std::fs::{self, OpenOptions};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

const INCLUDE_LINE: &str = "Include: eqzer.txt";
const BACKUP_FILE: &str = "config.eqzer.backup.txt";
#[cfg(target_os = "windows")]
const EQUALIZER_APO_CLSID: &str = "{EACD2258-FCAC-4FF4-B36D-419E924A65CD}";
#[cfg(target_os = "windows")]
const PKEY_FX_GUID_PREFIX: &str = "{d04e05a6-594b-4fb6-a80d-01af5eed7d1d},";

static WRITE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDeviceInfo {
    pub id: String,
    pub name: String,
    pub connection_name: String,
    pub apo_selector: String,
    pub apo_installed: bool,
    pub apo_mode: String,
    pub enhancements_disabled: bool,
    pub is_active: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApoStatus {
    pub installed: bool,
    pub install_path: String,
    pub config_path: String,
    pub main_config_path: String,
    pub config_writable: bool,
    pub eqzer_include_active: bool,
    pub hooked: bool,
    pub has_device_selector: bool,
    pub apo_active_device_count: usize,
    pub devices: Vec<AudioDeviceInfo>,
    pub detected_devices: Vec<String>,
    pub warnings: Vec<String>,
    pub platform: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ActionResult {
    pub ok: bool,
    pub message: String,
}

/// Strips Windows extended-length verbatim path prefix (`\\?\`) so `ShellExecuteW` / `open::that`
/// handles Tauri `resource_dir()` paths cleanly.
pub fn strip_verbatim_prefix(path: &Path) -> PathBuf {
    let s = path.to_string_lossy();
    if let Some(stripped) = s.strip_prefix(r"\\?\") {
        PathBuf::from(stripped)
    } else {
        path.to_path_buf()
    }
}

/// Case-insensitive prefix strip for Equalizer APO directives (`Stage:`, `Device:`, `GraphicEQ:`).
fn strip_prefix_ignore_ascii_case<'a>(s: &'a str, prefix: &str) -> Option<&'a str> {
    if s.len() >= prefix.len()
        && s.is_char_boundary(prefix.len())
        && s[..prefix.len()].eq_ignore_ascii_case(prefix)
    {
        Some(&s[prefix.len()..])
    } else {
        None
    }
}

/// Builds a human-readable UI display name (`DeviceDesc (AdapterName)`) AND an Equalizer APO
/// compatible `Device:` selector (`DeviceDesc AdapterName`, space-separated without synthetic
/// parentheses, matching Equalizer APO's `DeviceFilterFactory` string format).
pub fn build_device_display_and_selector(
    device_desc: &str,
    adapter_name: &str,
    friendly_fallback: &str,
    guid: &str,
) -> (String, String, String) {
    let desc = device_desc.trim();
    let adapter = adapter_name.trim();
    let fallback = friendly_fallback.trim();

    let (display_name, connection_name, apo_selector) = if !desc.is_empty() && !adapter.is_empty() {
        if desc.eq_ignore_ascii_case(adapter) {
            (desc.to_string(), desc.to_string(), desc.to_string())
        } else {
            (
                format!("{desc} ({adapter})"),
                desc.to_string(),
                format!("{desc} {adapter}"),
            )
        }
    } else if !desc.is_empty() {
        (desc.to_string(), desc.to_string(), desc.to_string())
    } else if !fallback.is_empty() {
        // Fallback e.g. "Speakers (Realtek Audio)" -> strip parens for APO selector
        let cleaned = fallback
            .replace('(', " ")
            .replace(')', " ")
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        (fallback.to_string(), fallback.to_string(), cleaned)
    } else if !adapter.is_empty() {
        (adapter.to_string(), adapter.to_string(), adapter.to_string())
    } else {
        (guid.to_string(), guid.to_string(), guid.to_string())
    };

    (display_name, connection_name, apo_selector)
}

/// Decodes raw bytes from `config.txt` supporting UTF-8 (with or without BOM),
/// UTF-16LE / UTF-16BE (with BOM), and falling back to Latin-1 / Windows-1252
/// so accented French Windows device names never cause UTF-8 read errors.
pub fn decode_config_bytes(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let u16s: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        return String::from_utf16_lossy(&u16s);
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let u16s: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|pair| u16::from_be_bytes([pair[0], pair[1]]))
            .collect();
        return String::from_utf16_lossy(&u16s);
    }
    let slice = if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        &bytes[3..]
    } else {
        bytes
    };
    match std::str::from_utf8(slice) {
        Ok(s) => s.to_string(),
        Err(_) => slice.iter().map(|&b| b as char).collect(),
    }
}

fn read_text_file_lossy(path: &Path) -> Result<String, std::io::Error> {
    let bytes = fs::read(path)?;
    Ok(decode_config_bytes(&bytes))
}

#[cfg(target_os = "windows")]
fn read_registry_install_and_config_paths() -> (Option<PathBuf>, Option<PathBuf>) {
    use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ};
    use winreg::RegKey;

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let key = match hklm.open_subkey_with_flags(r"SOFTWARE\EqualizerAPO", KEY_READ) {
        Ok(k) => k,
        Err(_) => return (None, None),
    };

    let install_path = key
        .get_value::<String, _>("InstallPath")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);

    let config_path = key
        .get_value::<String, _>("ConfigPath")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);

    (install_path, config_path)
}

pub fn apo_install_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let (reg_install, _) = read_registry_install_and_config_paths();
        if let Some(p) = reg_install {
            if p.exists() {
                return p;
            }
        }
        for env_key in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Ok(program_files) = std::env::var(env_key) {
                let candidate = PathBuf::from(program_files).join("EqualizerAPO");
                if candidate.exists() {
                    return candidate;
                }
            }
        }
        PathBuf::from(r"C:\Program Files\EqualizerAPO")
    }
    #[cfg(not(target_os = "windows"))]
    {
        let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".to_string());
        PathBuf::from(home).join(".config").join("eqzer").join("apo-sim")
    }
}

pub fn apo_config_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let (reg_install, reg_config) = read_registry_install_and_config_paths();
        if let Some(p) = reg_config {
            if p.exists() {
                return p;
            }
        }
        if let Some(install) = reg_install {
            let candidate = install.join("config");
            if candidate.exists() {
                return candidate;
            }
        }
        for env_key in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Ok(program_files) = std::env::var(env_key) {
                let candidate = PathBuf::from(program_files)
                    .join("EqualizerAPO")
                    .join("config");
                if candidate.exists() {
                    return candidate;
                }
            }
        }
        PathBuf::from(r"C:\Program Files\EqualizerAPO\config")
    }
    #[cfg(not(target_os = "windows"))]
    {
        let home = std::env::var("HOME").unwrap_or_else(|_| "/tmp".to_string());
        PathBuf::from(home).join(".config").join("eqzer").join("apo-sim")
    }
}

pub fn main_config_path() -> PathBuf {
    apo_config_dir().join("config.txt")
}

pub fn eqzer_config_path() -> PathBuf {
    apo_config_dir().join("eqzer.txt")
}

#[cfg(target_os = "windows")]
fn find_device_selector_exe() -> Option<PathBuf> {
    let mut roots: Vec<PathBuf> = vec![apo_install_dir()];
    for env_key in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Ok(pf) = std::env::var(env_key) {
            let p = PathBuf::from(pf).join("EqualizerAPO");
            if !roots.contains(&p) {
                roots.push(p);
            }
        }
    }
    // Equalizer APO 1.4.x renamed Configurator.exe -> DeviceSelector.exe
    for root in &roots {
        for exe_name in ["DeviceSelector.exe", "Configurator.exe"] {
            let candidate = root.join(exe_name);
            if candidate.exists() {
                return Some(candidate);
            }
        }
    }
    None
}

#[cfg(not(target_os = "windows"))]
fn find_device_selector_exe() -> Option<PathBuf> {
    None
}

/// Checks if `dir` (and `eqzer.txt` if present) is writable without churning `.tmp` files
/// inside Equalizer APO's watched `config\` directory when `eqzer.txt` already exists.
pub fn check_dir_writable(dir: &Path) -> bool {
    if !dir.exists() {
        return false;
    }
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let eqzer_path = dir.join("eqzer.txt");
    if eqzer_path.exists() {
        return OpenOptions::new().write(true).append(true).open(&eqzer_path).is_ok();
    }
    let probe = dir.join(".eqzer_write_probe.tmp");
    match fs::write(&probe, b"ok") {
        Ok(_) => {
            let _ = fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

pub fn has_eqzer_include(content: &str) -> bool {
    content.lines().any(|line| {
        let trimmed = line.trim().trim_start_matches('\u{feff}');
        !trimmed.starts_with('#') && trimmed.eq_ignore_ascii_case(INCLUDE_LINE)
    })
}

/// Detects if `Stage: capture` is active right before `Include: eqzer.txt`,
/// which would cause Equalizer APO to skip EQzer on playback streams.
pub fn has_stage_capture_before_include(content: &str) -> bool {
    let mut capture_only = false;
    for line in content.lines() {
        let trimmed = line.trim().trim_start_matches('\u{feff}');
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if trimmed.eq_ignore_ascii_case(INCLUDE_LINE) {
            return capture_only;
        }
        if let Some(rest) = strip_prefix_ignore_ascii_case(trimmed, "Stage:") {
            let lower = rest.trim().to_ascii_lowercase();
            capture_only = lower.contains("capture")
                && !lower.contains("pre-mix")
                && !lower.contains("post-mix");
        }
    }
    false
}

pub fn extract_device_hints(content: &str) -> Vec<String> {
    let mut devices = Vec::new();
    for line in content.lines() {
        let trimmed = line.trim().trim_start_matches('\u{feff}');
        if let Some(rest) = strip_prefix_ignore_ascii_case(trimmed, "Device:") {
            let dev = rest.trim();
            if !dev.is_empty()
                && !dev.eq_ignore_ascii_case("all")
                && !devices.contains(&dev.to_string())
            {
                devices.push(dev.to_string());
            }
        }
    }
    devices
}

#[cfg(target_os = "windows")]
fn enumerate_windows_audio_devices() -> (Vec<AudioDeviceInfo>, Vec<String>) {
    use std::collections::HashSet;
    use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ};
    use winreg::RegKey;

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);

    // Collect GUIDs previously registered in EqualizerAPO\Child APOs (to detect Windows Update wipes)
    let mut child_apo_guids: HashSet<String> = HashSet::new();
    if let Ok(child_key) =
        hklm.open_subkey_with_flags(r"SOFTWARE\EqualizerAPO\Child APOs", KEY_READ)
    {
        for name in child_key.enum_keys().flatten() {
            child_apo_guids.insert(name.to_ascii_lowercase());
        }
    }

    let render_key = match hklm.open_subkey_with_flags(
        r"SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Render",
        KEY_READ,
    ) {
        Ok(k) => k,
        Err(_) => return (Vec::new(), Vec::new()),
    };

    let mut devices = Vec::new();
    let mut wiped_devices = Vec::new();
    let clsid_lower = EQUALIZER_APO_CLSID.to_ascii_lowercase();

    for guid in render_key.enum_keys().flatten() {
        let dev_key = match render_key.open_subkey_with_flags(&guid, KEY_READ) {
            Ok(k) => k,
            Err(_) => continue,
        };

        // DEVICE_STATE_ACTIVE == 1
        let state: u32 = dev_key.get_value("DeviceState").unwrap_or(0);
        if state != 1 {
            continue;
        }

        let mut device_desc = String::new();
        let mut adapter_name = String::new();
        let mut friendly_fallback = String::new();
        if let Ok(props) = dev_key.open_subkey_with_flags("Properties", KEY_READ) {
            // PKEY_Device_DeviceDesc: e.g. "Speakers", "Haut-parleurs", "Headphones"
            if let Ok(v) = props.get_value::<String, _>("{a45c254e-df1c-4efd-8020-67d146a850e0},2")
            {
                device_desc = v.trim().to_string();
            }
            // PKEY_DeviceInterface_FriendlyName: e.g. "Realtek(R) Audio", "INZONE H9 II - Game"
            if let Ok(v) = props.get_value::<String, _>("{b3f8fa53-0004-438e-9003-51a46e139bfc},6")
            {
                adapter_name = v.trim().to_string();
            }
            // PKEY_Device_FriendlyName fallback
            if let Ok(v) = props.get_value::<String, _>("{a45c254e-df1c-4efd-8020-67d146a850e0},14")
            {
                friendly_fallback = v.trim().to_string();
            }
        }

        let (display_name, connection_name, apo_selector) = build_device_display_and_selector(
            &device_desc,
            &adapter_name,
            &friendly_fallback,
            &guid,
        );

        let mut enhancements_disabled = false;
        let mut has_lfx = false;
        let mut has_gfx = false;
        let mut has_sfx = false;
        let mut has_mfx = false;
        let mut has_efx = false;

        if let Ok(fx) = dev_key.open_subkey_with_flags("FxProperties", KEY_READ) {
            // {1da5d803-d492-4edd-8c23-e0c0ffee7f0e},5 == Disable_SysFx
            if let Ok(disabled) =
                fx.get_value::<u32, _>("{1da5d803-d492-4edd-8c23-e0c0ffee7f0e},5")
            {
                enhancements_disabled = disabled != 0;
            }

            for (val_name, val_data) in fx.enum_values().flatten() {
                let lower_name = val_name.to_ascii_lowercase();
                if !lower_name.starts_with(PKEY_FX_GUID_PREFIX) {
                    continue;
                }
                let raw_text = String::from_utf8_lossy(&val_data.bytes).to_ascii_lowercase();
                let utf16_text = if val_data.bytes.len() >= 2 && val_data.bytes.len() % 2 == 0 {
                    let u16s: Vec<u16> = val_data
                        .bytes
                        .chunks_exact(2)
                        .map(|c| u16::from_le_bytes([c[0], c[1]]))
                        .collect();
                    String::from_utf16_lossy(&u16s).to_ascii_lowercase()
                } else {
                    String::new()
                };

                if raw_text.contains(&clsid_lower) || utf16_text.contains(&clsid_lower) {
                    if lower_name.ends_with(",1") {
                        has_lfx = true;
                    } else if lower_name.ends_with(",2") {
                        has_gfx = true;
                    } else if lower_name.ends_with(",5") || lower_name.ends_with(",13") {
                        has_sfx = true;
                    } else if lower_name.ends_with(",6") || lower_name.ends_with(",14") {
                        has_mfx = true;
                    } else if lower_name.ends_with(",7") || lower_name.ends_with(",15") {
                        has_efx = true;
                    }
                }
            }
        }

        // Only trust actual FxProperties CLSID hooks — stale Child APOs subkeys remain
        // after Windows 11 or driver updates wipe FxProperties!
        let apo_installed = has_lfx || has_gfx || has_sfx || has_mfx || has_efx;
        let in_child_apos = child_apo_guids.contains(&guid.to_ascii_lowercase());
        if in_child_apos && !apo_installed {
            wiped_devices.push(display_name.clone());
        }

        let apo_mode = if has_sfx && has_efx {
            "SFX/EFX".to_string()
        } else if has_sfx && has_mfx {
            "SFX/MFX".to_string()
        } else if has_lfx || has_gfx {
            "LFX/GFX".to_string()
        } else if has_sfx {
            "SFX".to_string()
        } else if has_efx {
            "EFX".to_string()
        } else if has_mfx {
            "MFX".to_string()
        } else if in_child_apos {
            "Unhooked (re-enable)".to_string()
        } else {
            "Not installed".to_string()
        };

        devices.push(AudioDeviceInfo {
            id: guid,
            name: display_name,
            connection_name,
            apo_selector,
            apo_installed,
            apo_mode,
            enhancements_disabled,
            is_active: true,
        });
    }

    // Sort: APO-installed devices first, then alphabetical
    devices.sort_by(|a, b| {
        b.apo_installed
            .cmp(&a.apo_installed)
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
    });

    (devices, wiped_devices)
}

#[cfg(not(target_os = "windows"))]
fn enumerate_windows_audio_devices() -> (Vec<AudioDeviceInfo>, Vec<String>) {
    (Vec::new(), Vec::new())
}

pub fn get_status() -> ApoStatus {
    let install_dir = apo_install_dir();
    let dir = apo_config_dir();
    let cfg_path = main_config_path();
    let eqzer_path = eqzer_config_path();

    let device_selector_exe = find_device_selector_exe();
    let has_device_selector = device_selector_exe.is_some();
    let installed = dir.exists() || cfg_path.exists() || has_device_selector;
    let config_writable = check_dir_writable(&dir);

    let mut hooked = false;
    let mut warnings: Vec<String> = Vec::new();
    let mut detected_devices: Vec<String> = Vec::new();

    let (devices, _wiped_devices) = enumerate_windows_audio_devices();
    let apo_active_device_count = devices.iter().filter(|d| d.apo_installed).count();

    for d in &devices {
        if !d.apo_selector.is_empty() && !detected_devices.contains(&d.apo_selector) {
            detected_devices.push(d.apo_selector.clone());
        }
    }

    if installed && cfg_path.exists() {
        match read_text_file_lossy(&cfg_path) {
            Ok(content) => {
                hooked = has_eqzer_include(&content);
                if hooked && has_stage_capture_before_include(&content) {
                    warnings.push(
                        "config.txt has 'Stage: capture' before Include: eqzer.txt — playback EQ may be bypassed."
                            .to_string(),
                    );
                }
                for hint in extract_device_hints(&content) {
                    if !detected_devices.contains(&hint) {
                        detected_devices.push(hint);
                    }
                }
            }
            Err(err) => {
                warnings.push(format!("Could not read config.txt: {err}"));
            }
        }
    }

    if installed && !config_writable {
        warnings.push(
            "No write permission on Equalizer APO config folder. Click 'Fix Permissions (Admin)'."
                .to_string(),
        );
    }

    #[cfg(target_os = "windows")]
    if installed {
        for wiped in &_wiped_devices {
            warnings.push(format!(
                "A Windows or audio driver update unhooked Equalizer APO from '{wiped}'. Open Device Selector, re-check it, then click 'Restart Audio Service'."
            ));
        }
        if !devices.is_empty() && apo_active_device_count == 0 {
            warnings.push(
                "Equalizer APO is installed, but NOT enabled on any active playback device! Open Device Selector, check your headset/speakers, then click 'Restart Audio Service'."
                    .to_string(),
            );
        }
        for dev in &devices {
            if dev.apo_installed && dev.enhancements_disabled {
                warnings.push(format!(
                    "Windows 11 'Audio Enhancements' are DISABLED on '{}'. Open Windows Sound Settings and enable Audio Enhancements.",
                    dev.name
                ));
            }
            if dev.apo_installed && dev.apo_mode == "LFX/GFX" {
                warnings.push(format!(
                    "'{}' uses legacy LFX/GFX mode. On Windows 11, if EQ has no effect, open Device Selector → Troubleshooting Options → select 'Install as SFX/EFX'.",
                    dev.name
                ));
            }
        }
    }

    let message = if !installed {
        "Equalizer APO not detected. Install the bundled audio engine in 1 click for zero-hijack Windows 11 EQ."
            .to_string()
    } else if !config_writable {
        "Equalizer APO found, but config folder is read-only. Click 'Fix Permissions (Admin)'."
            .to_string()
    } else if !hooked {
        "Equalizer APO found! Click 'Connect EQzer Safely' to add a single reversible Include line."
            .to_string()
    } else if !warnings.is_empty() {
        warnings[0].clone()
    } else {
        "Connected via single non-destructive Include line in config.txt.".to_string()
    };

    ApoStatus {
        installed,
        install_path: install_dir.display().to_string(),
        config_path: eqzer_path.display().to_string(),
        main_config_path: cfg_path.display().to_string(),
        config_writable,
        eqzer_include_active: hooked,
        hooked,
        has_device_selector,
        apo_active_device_count,
        devices,
        detected_devices,
        warnings,
        platform: if cfg!(target_os = "windows") {
            "windows".to_string()
        } else {
            "web-preview".to_string()
        },
        message,
    }
}

/// Atomically writes a file with serialization + retry backoff so Equalizer APO's
/// `Audiosrv` file watcher never reads a truncated file or triggers `ERROR_SHARING_VIOLATION`.
pub fn write_file_atomic_with_retry(target: &Path, content: &str) -> Result<(), String> {
    let _guard = WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let tmp_path = target.with_extension("txt.tmp");

    let mut last_err = String::new();
    for attempt in 0..5 {
        match fs::write(&tmp_path, content) {
            Ok(_) => match fs::rename(&tmp_path, target) {
                Ok(_) => return Ok(()),
                Err(_) => {
                    let _ = fs::remove_file(&tmp_path);
                    match fs::write(target, content) {
                        Ok(_) => return Ok(()),
                        Err(e) => last_err = e.to_string(),
                    }
                }
            },
            Err(e) => {
                let _ = fs::remove_file(&tmp_path);
                last_err = e.to_string();
            }
        }
        if attempt < 4 {
            thread::sleep(Duration::from_millis(25 * (attempt as u64 + 1)));
        }
    }
    Err(last_err)
}

/// Writes `eqzer.txt` safely so Equalizer APO's Windows file watcher (`ReadDirectoryChangesW`)
/// hot-reloads immediately without partial reads or sharing violations.
pub fn write_eqzer_config(content: &str) -> ActionResult {
    let dir = apo_config_dir();
    if !dir.exists() {
        return ActionResult {
            ok: false,
            message: format!("Equalizer APO config directory not found at {}", dir.display()),
        };
    }

    let target = eqzer_config_path();
    match write_file_atomic_with_retry(&target, content) {
        Ok(_) => ActionResult {
            ok: true,
            message: "Synced eqzer.txt".to_string(),
        },
        Err(err) => ActionResult {
            ok: false,
            message: format!(
                "Cannot write eqzer.txt (click 'Fix Permissions' in Setup): {err}"
            ),
        },
    }
}

/// Comments out Equalizer APO's stock demo lines (`Preamp: -6 dB`, `Include: example.txt`,
/// stock `GraphicEQ:`) so they don't stack on top of EQzer.
pub fn sanitize_stock_config_lines(content: &str) -> String {
    let is_stock_default = content.lines().any(|l| {
        let t = l.trim().trim_start_matches('\u{feff}');
        t.eq_ignore_ascii_case("Include: example.txt")
    });

    if !is_stock_default {
        return content.to_string();
    }

    let mut out = Vec::new();
    for line in content.lines() {
        let trimmed = line.trim().trim_start_matches('\u{feff}');
        if trimmed.eq_ignore_ascii_case("Preamp: -6 dB")
            || trimmed.eq_ignore_ascii_case("Include: example.txt")
            || strip_prefix_ignore_ascii_case(trimmed, "GraphicEQ:").is_some()
        {
            out.push(format!("# [EQzer] {line}"));
        } else {
            out.push(line.to_string());
        }
    }
    out.join("\r\n") + "\r\n"
}

/// Safely connects EQzer to Equalizer APO's `config.txt` after creating a one-time backup.
pub fn install_include_in_dir(dir: &Path) -> ActionResult {
    if !dir.exists() {
        return ActionResult {
            ok: false,
            message: format!("Equalizer APO config directory not found at {}", dir.display()),
        };
    }

    let cfg_path = dir.join("config.txt");
    let backup_path = dir.join(BACKUP_FILE);

    let content = if cfg_path.exists() {
        match read_text_file_lossy(&cfg_path) {
            Ok(c) => c,
            Err(err) => {
                return ActionResult {
                    ok: false,
                    message: format!("Failed to read config.txt: {err}"),
                };
            }
        }
    } else {
        String::new()
    };

    if has_eqzer_include(&content) {
        let cleaned = sanitize_stock_config_lines(&content);
        if cleaned != content {
            if let Err(err) = write_file_atomic_with_retry(&cfg_path, &cleaned) {
                return ActionResult {
                    ok: false,
                    message: format!(
                        "EQzer is included, but failed to clean stock -6 dB line (check permissions): {err}"
                    ),
                };
            }
        }
        return ActionResult {
            ok: true,
            message: "EQzer is connected safely.".to_string(),
        };
    }

    if cfg_path.exists() && !backup_path.exists() {
        if let Err(err) = fs::write(&backup_path, &content) {
            return ActionResult {
                ok: false,
                message: format!(
                    "Permission error creating backup {BACKUP_FILE} (click 'Fix Permissions'): {err}"
                ),
            };
        }
    }

    let mut updated = sanitize_stock_config_lines(&content);
    if !updated.ends_with('\n') && !updated.is_empty() {
        updated.push_str("\r\n");
    }
    updated.push_str("\r\n# Managed by EQzer (safe to remove)\r\n");
    updated.push_str(INCLUDE_LINE);
    updated.push_str("\r\n");

    match write_file_atomic_with_retry(&cfg_path, &updated) {
        Ok(_) => ActionResult {
            ok: true,
            message: format!("Connected! Original config backed up to {BACKUP_FILE}."),
        },
        Err(err) => ActionResult {
            ok: false,
            message: format!(
                "Permission error updating config.txt (click 'Fix Permissions'): {err}"
            ),
        },
    }
}

pub fn install_include() -> ActionResult {
    install_include_in_dir(&apo_config_dir())
}

/// Cleanly removes EQzer's Include line from `config.txt` (restoring backup if present).
pub fn remove_include_in_dir(dir: &Path) -> ActionResult {
    let cfg_path = dir.join("config.txt");
    let backup_path = dir.join(BACKUP_FILE);

    if backup_path.exists() {
        if let Ok(backup) = read_text_file_lossy(&backup_path) {
            if write_file_atomic_with_retry(&cfg_path, &backup).is_ok() {
                let _ = fs::remove_file(&backup_path);
                return ActionResult {
                    ok: true,
                    message: "EQzer unhooked and original config.txt restored.".to_string(),
                };
            }
        }
    }

    if !cfg_path.exists() {
        return ActionResult {
            ok: false,
            message: "config.txt not found.".to_string(),
        };
    }

    let content = match read_text_file_lossy(&cfg_path) {
        Ok(c) => c,
        Err(err) => {
            return ActionResult {
                ok: false,
                message: format!("Failed to read config.txt: {err}"),
            };
        }
    };

    let filtered: Vec<&str> = content
        .lines()
        .filter(|line| {
            let trimmed = line.trim().trim_start_matches('\u{feff}');
            !trimmed.eq_ignore_ascii_case(INCLUDE_LINE)
                && trimmed != "# Managed by EQzer (safe to remove)"
        })
        .collect();

    let next_content = if filtered.is_empty() {
        String::new()
    } else {
        filtered.join("\r\n") + "\r\n"
    };

    match write_file_atomic_with_retry(&cfg_path, &next_content) {
        Ok(_) => ActionResult {
            ok: true,
            message: "EQzer unhooked cleanly. Your original Equalizer APO config is untouched."
                .to_string(),
        },
        Err(err) => ActionResult {
            ok: false,
            message: format!("Failed to update config.txt: {err}"),
        },
    }
}

pub fn remove_include() -> ActionResult {
    remove_include_in_dir(&apo_config_dir())
}

/// Launches the bundled Equalizer APO installer packaged inside EQzer's resources.
pub fn launch_bundled_installer(resource_dir: Option<PathBuf>) -> ActionResult {
    #[cfg(target_os = "windows")]
    {
        if let Some(dir) = resource_dir {
            let clean_dir = strip_verbatim_prefix(&dir);
            let candidates = [
                clean_dir.join("resources").join("EqualizerAPO-Setup.exe"),
                clean_dir.join("EqualizerAPO-Setup.exe"),
            ];
            for path in candidates {
                if path.exists() {
                    return match open::that(&path) {
                        Ok(_) => ActionResult {
                            ok: true,
                            message: "Audio engine installer launched! Check your headset/speakers in Device Selector, then click 'Restart Audio Service' and 'Connect EQzer Safely'."
                                .to_string(),
                        },
                        Err(err) => ActionResult {
                            ok: false,
                            message: format!("Failed to launch bundled installer: {err}"),
                        },
                    };
                }
            }
        }
        ActionResult {
            ok: false,
            message: "Bundled installer not found in this build. Please use the official EQzer Windows 11 setup installer."
                .to_string(),
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = resource_dir;
        ActionResult {
            ok: false,
            message: "Available only inside the Windows 11 EQzer desktop app.".to_string(),
        }
    }
}

/// Opens Equalizer APO's Device Selector (`DeviceSelector.exe` on 1.4.x, or `Configurator.exe` on 1.3.x).
pub fn open_configurator() -> ActionResult {
    #[cfg(target_os = "windows")]
    {
        if let Some(exe) = find_device_selector_exe() {
            let clean_exe = strip_verbatim_prefix(&exe);
            return match open::that(&clean_exe) {
                Ok(_) => ActionResult {
                    ok: true,
                    message: format!(
                        "Opened {} — check your headset/speakers (for Windows 11, try Troubleshooting Options → SFX/EFX if needed), then click 'Restart Audio Service'.",
                        clean_exe.file_name().and_then(|n| n.to_str()).unwrap_or("DeviceSelector.exe")
                    ),
                },
                Err(err) => ActionResult {
                    ok: false,
                    message: format!("Failed to open Device Selector: {err}"),
                },
            };
        }
        ActionResult {
            ok: false,
            message: "Equalizer APO Device Selector not found — install the audio engine first."
                .to_string(),
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        ActionResult {
            ok: false,
            message: "Available only on Windows 11.".to_string(),
        }
    }
}

/// Grants locale-independent write permissions to Authenticated Users (*S-1-5-11)
/// and read permissions to LOCAL SERVICE (*S-1-5-19) on Equalizer APO's config directory.
pub fn fix_permissions() -> ActionResult {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;

        let dir = apo_config_dir();
        if !dir.exists() {
            return ActionResult {
                ok: false,
                message: format!("Config directory does not exist: {}", dir.display()),
            };
        }

        // Strip trailing backslashes so Windows CommandLineToArgvW never sees `\"`
        let clean_dir = strip_verbatim_prefix(&dir);
        let dir_str = clean_dir
            .to_string_lossy()
            .trim_end_matches(['\\', '/'])
            .replace('\'', "''");
        let ps_cmd = format!(
            "$ErrorActionPreference = 'Stop'; $p = Start-Process -FilePath 'icacls.exe' -ArgumentList '\"{dir_str}\" /grant *S-1-5-11:(OI)(CI)M /grant *S-1-5-19:(OI)(CI)R /T /C' -Verb RunAs -Wait -PassThru -WindowStyle Hidden; exit $p.ExitCode"
        );

        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        match Command::new("powershell")
            .creation_flags(CREATE_NO_WINDOW)
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &ps_cmd])
            .status()
        {
            Ok(status) if status.success() => {
                if check_dir_writable(&dir) {
                    ActionResult {
                        ok: true,
                        message: "Folder permissions verified! EQzer can now write live configs without admin prompts."
                            .to_string(),
                    }
                } else {
                    ActionResult {
                        ok: false,
                        message: "icacls finished, but the config folder is still not writable (check Windows Controlled Folder Access)."
                            .to_string(),
                    }
                }
            }
            Ok(status) => ActionResult {
                ok: false,
                message: format!(
                    "Permission update was cancelled or failed (exit code {:?}).",
                    status.code()
                ),
            },
            Err(err) => ActionResult {
                ok: false,
                message: format!("Failed to invoke elevated icacls: {err}"),
            },
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        ActionResult {
            ok: false,
            message: "Available only on Windows 11.".to_string(),
        }
    }
}

/// Restarts Windows Audio Endpoint Builder & Windows Audio (`Audiosrv`) with elevation
/// so Equalizer APO changes take effect immediately without requiring a full PC reboot.
pub fn restart_audio_service() -> ActionResult {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;

        let ps_cmd = "$ErrorActionPreference = 'Stop'; $p = Start-Process -FilePath 'powershell.exe' -ArgumentList '-NoProfile -ExecutionPolicy Bypass -Command \"$ErrorActionPreference=''Stop''; Restart-Service -Name AudioEndpointBuilder -Force; Start-Service -Name Audiosrv\"' -Verb RunAs -Wait -PassThru -WindowStyle Hidden; exit $p.ExitCode";

        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        match Command::new("powershell")
            .creation_flags(CREATE_NO_WINDOW)
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps_cmd])
            .status()
        {
            Ok(status) if status.success() => ActionResult {
                ok: true,
                message: "Windows Audio services restarted! Equalizer APO changes are now live."
                    .to_string(),
            },
            Ok(status) => ActionResult {
                ok: false,
                message: format!(
                    "Audio service restart was cancelled or failed (exit code {:?}).",
                    status.code()
                ),
            },
            Err(err) => ActionResult {
                ok: false,
                message: format!("Failed to restart Windows Audio service: {err}"),
            },
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        ActionResult {
            ok: false,
            message: "Available only on Windows 11.".to_string(),
        }
    }
}

/// Opens Windows 11 Sound Settings (`ms-settings:sound`) so the user can verify
/// Audio Enhancements = On and Spatial Sound = Off.
pub fn open_sound_settings() -> ActionResult {
    #[cfg(target_os = "windows")]
    {
        match open::that("ms-settings:sound") {
            Ok(_) => ActionResult {
                ok: true,
                message: "Opened Windows Sound Settings. Check that 'Audio enhancements' is enabled on your output device."
                    .to_string(),
            },
            Err(err) => ActionResult {
                ok: false,
                message: format!("Failed to open Windows Sound Settings: {err}"),
            },
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        ActionResult {
            ok: false,
            message: "Available only on Windows 11.".to_string(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("eqzer_test_{label}_{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn builds_valid_display_name_and_apo_selector() {
        let (name, conn, sel) =
            build_device_display_and_selector("Haut-parleurs", "Realtek(R) Audio", "", "{guid}");
        assert_eq!(name, "Haut-parleurs (Realtek(R) Audio)");
        assert_eq!(conn, "Haut-parleurs");
        assert_eq!(sel, "Haut-parleurs Realtek(R) Audio");

        // Fallback when DeviceDesc is empty
        let (name2, _, sel2) =
            build_device_display_and_selector("", "", "Speakers (Realtek Audio)", "{guid}");
        assert_eq!(name2, "Speakers (Realtek Audio)");
        assert_eq!(sel2, "Speakers Realtek Audio");
    }

    #[test]
    fn strips_windows_verbatim_prefix() {
        let p = Path::new(r"\\?\C:\Program Files\EQzer\resources\EqualizerAPO-Setup.exe");
        assert_eq!(
            strip_verbatim_prefix(p),
            PathBuf::from(r"C:\Program Files\EQzer\resources\EqualizerAPO-Setup.exe")
        );
        let normal = Path::new(r"C:\Program Files\EqualizerAPO");
        assert_eq!(strip_verbatim_prefix(normal), normal);
    }

    #[test]
    fn detects_active_include_line_and_ignores_comments_and_bom() {
        assert!(!has_eqzer_include("# Include: eqzer.txt\nPreamp: 0 dB\n"));
        assert!(has_eqzer_include("Preamp: 0 dB\nInclude: eqzer.txt\n"));
        assert!(has_eqzer_include("  include: eqzer.txt  \n"));
        assert!(has_eqzer_include("\u{feff}Include: eqzer.txt\r\n"));
    }

    #[test]
    fn extracts_non_all_device_hints_case_insensitively() {
        let sample = "\u{feff}device: all\nDEVICE: INZONE H9 II - Game\nDevice: Haut-parleurs\n";
        let hints = extract_device_hints(sample);
        assert_eq!(hints, vec!["INZONE H9 II - Game", "Haut-parleurs"]);
    }

    #[test]
    fn decodes_utf8_bom_utf16le_and_windows1252() {
        let utf8_bom = b"\xEF\xBB\xBFDevice: Haut-parleurs\n";
        assert_eq!(decode_config_bytes(utf8_bom), "Device: Haut-parleurs\n");

        // Windows-1252 'é' is 0xE9
        let ansi = b"Device: \xE9couteurs\n";
        assert_eq!(decode_config_bytes(ansi), "Device: écouteurs\n");

        // UTF-16LE BOM + "OK"
        let utf16 = b"\xFF\xFEO\x00K\x00";
        assert_eq!(decode_config_bytes(utf16), "OK");
    }

    #[test]
    fn detects_stage_capture_before_include_case_insensitively() {
        let bad = "stage: capture\nInclude: eqzer.txt\n";
        assert!(has_stage_capture_before_include(bad));

        let reset = "Stage: capture\nSTAGE: post-mix\nInclude: eqzer.txt\n";
        assert!(!has_stage_capture_before_include(reset));

        let after = "Include: eqzer.txt\nStage: capture\n";
        assert!(!has_stage_capture_before_include(after));
    }

    #[test]
    fn sanitizes_stock_config_only_when_example_present() {
        let stock = "Preamp: -6 dB\nInclude: example.txt\ngraphiceq: 25 0; 40 0\n";
        let cleaned = sanitize_stock_config_lines(stock);
        assert!(cleaned.contains("# [EQzer] Preamp: -6 dB"));
        assert!(cleaned.contains("# [EQzer] Include: example.txt"));
        assert!(cleaned.contains("# [EQzer] graphiceq: 25 0; 40 0"));

        let custom = "Preamp: -6 dB\nFilter: ON PK Fc 100 Hz Gain 2 dB Q 1.4\n";
        assert_eq!(sanitize_stock_config_lines(custom), custom);
    }

    #[test]
    fn install_and_remove_include_roundtrip_restores_backup() {
        let dir = make_temp_dir("roundtrip");
        let cfg = dir.join("config.txt");
        let original = "Preamp: -6 dB\r\nInclude: example.txt\r\n";
        fs::write(&cfg, original).unwrap();

        let res = install_include_in_dir(&dir);
        assert!(res.ok, "install failed: {}", res.message);

        let after_install = read_text_file_lossy(&cfg).unwrap();
        assert!(has_eqzer_include(&after_install));
        assert!(after_install.contains("# [EQzer] Preamp: -6 dB"));
        assert!(dir.join(BACKUP_FILE).exists());

        let rem = remove_include_in_dir(&dir);
        assert!(rem.ok, "remove failed: {}", rem.message);

        let after_remove = read_text_file_lossy(&cfg).unwrap();
        assert_eq!(after_remove, original);
        assert!(!dir.join(BACKUP_FILE).exists());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn install_include_creates_config_txt_if_missing() {
        let dir = make_temp_dir("missing_cfg");
        let res = install_include_in_dir(&dir);
        assert!(res.ok, "install failed: {}", res.message);
        let content = read_text_file_lossy(&dir.join("config.txt")).unwrap();
        assert!(has_eqzer_include(&content));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn atomic_write_writes_cleanly_and_leaves_no_tmp() {
        let dir = make_temp_dir("atomic");
        let target = dir.join("eqzer.txt");
        write_file_atomic_with_retry(&target, "Device: all\r\nPreamp: -2.0 dB\r\n").unwrap();
        assert_eq!(
            fs::read_to_string(&target).unwrap(),
            "Device: all\r\nPreamp: -2.0 dB\r\n"
        );
        assert!(!target.with_extension("txt.tmp").exists());
        assert!(check_dir_writable(&dir));
        let _ = fs::remove_dir_all(&dir);
    }
}
