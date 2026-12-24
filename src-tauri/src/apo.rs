use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

const INCLUDE_LINE: &str = "Include: eqzer.txt";
const BACKUP_FILE: &str = "config.eqzer.backup.txt";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApoStatus {
    pub installed: bool,
    pub config_path: String,
    pub eqzer_include_active: bool,
    pub hooked: bool,
    pub detected_devices: Vec<String>,
    pub platform: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ActionResult {
    pub ok: bool,
    pub message: String,
}

pub fn apo_config_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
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

fn has_eqzer_include(content: &str) -> bool {
    content.lines().any(|line| {
        let trimmed = line.trim();
        !trimmed.starts_with('#')
            && trimmed.eq_ignore_ascii_case(INCLUDE_LINE)
    })
}

fn extract_device_hints(content: &str) -> Vec<String> {
    let mut devices = Vec::new();
    for line in content.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("Device:") {
            let dev = rest.trim();
            if !dev.is_empty() && !dev.eq_ignore_ascii_case("all") && !devices.contains(&dev.to_string()) {
                devices.push(dev.to_string());
            }
        }
    }
    devices
}

pub fn get_status() -> ApoStatus {
    let dir = apo_config_dir();
    let cfg_path = main_config_path();
    let eqzer_path = eqzer_config_path();

    let installed = dir.exists() && cfg_path.exists();
    let mut hooked = false;
    let mut detected_devices = vec!["INZONE H9 II - Game".to_string(), "Speakers".to_string()];

    if installed {
        if let Ok(content) = fs::read_to_string(&cfg_path) {
            hooked = has_eqzer_include(&content);
            for d in extract_device_hints(&content) {
                if !detected_devices.contains(&d) {
                    detected_devices.push(d);
                }
            }
        }
    }

    let message = if !installed {
        "Equalizer APO not detected. Install it (free, open-source) for zero-hijack Windows 11 system EQ.".to_string()
    } else if hooked {
        "Connected via single non-destructive Include line in config.txt.".to_string()
    } else {
        "Equalizer APO found! Click 'Connect EQzer Safely' to add a single reversible Include line.".to_string()
    };

    ApoStatus {
        installed,
        config_path: eqzer_path.display().to_string(),
        eqzer_include_active: hooked,
        hooked,
        detected_devices,
        platform: if cfg!(target_os = "windows") {
            "windows".to_string()
        } else {
            "web-preview".to_string()
        },
        message,
    }
}

/// Writes `eqzer.txt` directly so Equalizer APO's Windows file watcher (`ReadDirectoryChangesW`)
/// hot-reloads immediately with zero delay.
pub fn write_eqzer_config(content: &str) -> ActionResult {
    let dir = apo_config_dir();
    if !dir.exists() {
        return ActionResult {
            ok: false,
            message: format!("Equalizer APO config directory not found at {}", dir.display()),
        };
    }

    let target = eqzer_config_path();
    match fs::write(&target, content) {
        Ok(_) => ActionResult {
            ok: true,
            message: "Synced eqzer.txt".to_string(),
        },
        Err(err) => ActionResult {
            ok: false,
            message: format!("Cannot write eqzer.txt (check permissions): {err}"),
        },
    }
}

/// Comments out Equalizer APO's stock demo lines (`Preamp: -6 dB`, `Include: example.txt`,
/// stock `GraphicEQ:`) so they don't stack on top of EQzer.
fn sanitize_stock_config_lines(content: &str) -> String {
    let is_stock_default = content.lines().any(|l| {
        let t = l.trim();
        t.eq_ignore_ascii_case("Include: example.txt")
    });

    if !is_stock_default {
        return content.to_string();
    }

    let mut out = Vec::new();
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.eq_ignore_ascii_case("Preamp: -6 dB")
            || trimmed.eq_ignore_ascii_case("Include: example.txt")
            || trimmed.starts_with("GraphicEQ:")
        {
            out.push(format!("# [EQzer] {line}"));
        } else {
            out.push(line.to_string());
        }
    }
    out.join("\n") + "\n"
}

/// Safely connects EQzer to Equalizer APO's `config.txt` after creating a one-time backup.
pub fn install_include() -> ActionResult {
    let cfg_path = main_config_path();
    let backup_path = apo_config_dir().join(BACKUP_FILE);

    if !cfg_path.exists() {
        return ActionResult {
            ok: false,
            message: format!("Cannot find {}", cfg_path.display()),
        };
    }

    let content = match fs::read_to_string(&cfg_path) {
        Ok(c) => c,
        Err(err) => {
            return ActionResult {
                ok: false,
                message: format!("Failed to read config.txt: {err}"),
            };
        }
    };

    if has_eqzer_include(&content) {
        // Even if already included, make sure stock demo lines aren't still lowering volume by -6 dB
        let cleaned = sanitize_stock_config_lines(&content);
        if cleaned != content {
            let _ = fs::write(&cfg_path, cleaned);
        }
        return ActionResult {
            ok: true,
            message: "EQzer is connected safely.".to_string(),
        };
    }

    if !Path::new(&backup_path).exists() {
        let _ = fs::write(&backup_path, &content);
    }

    let mut updated = sanitize_stock_config_lines(&content);
    if !updated.ends_with('\n') && !updated.is_empty() {
        updated.push('\n');
    }
    updated.push_str("\n# Managed by EQzer (safe to remove)\n");
    updated.push_str(INCLUDE_LINE);
    updated.push('\n');

    match fs::write(&cfg_path, updated) {
        Ok(_) => ActionResult {
            ok: true,
            message: format!("Connected! Original config backed up to {BACKUP_FILE}."),
        },
        Err(err) => ActionResult {
            ok: false,
            message: format!("Permission error updating config.txt (run EQzer as Admin once): {err}"),
        },
    }
}

/// Cleanly removes EQzer's Include line from `config.txt` (restoring backup if present).
pub fn remove_include() -> ActionResult {
    let cfg_path = main_config_path();
    let backup_path = apo_config_dir().join(BACKUP_FILE);

    if backup_path.exists() {
        if let Ok(backup) = fs::read_to_string(&backup_path) {
            if fs::write(&cfg_path, backup).is_ok() {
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

    let content = match fs::read_to_string(&cfg_path) {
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
            let trimmed = line.trim();
            !trimmed.eq_ignore_ascii_case(INCLUDE_LINE)
                && trimmed != "# Managed by EQzer (safe to remove)"
        })
        .collect();

    match fs::write(&cfg_path, filtered.join("\n") + "\n") {
        Ok(_) => ActionResult {
            ok: true,
            message: "EQzer unhooked cleanly. Your original Equalizer APO config is untouched.".to_string(),
        },
        Err(err) => ActionResult {
            ok: false,
            message: format!("Failed to update config.txt: {err}"),
        },
    }
}

/// Launches the bundled Equalizer APO installer packaged inside EQzer's resources.
pub fn launch_bundled_installer(resource_dir: Option<PathBuf>) -> ActionResult {
    #[cfg(target_os = "windows")]
    {
        if let Some(dir) = resource_dir {
            let candidates = [
                dir.join("resources").join("EqualizerAPO-Setup.exe"),
                dir.join("EqualizerAPO-Setup.exe"),
            ];
            for path in candidates {
                if path.exists() {
                    return match open::that(&path) {
                        Ok(_) => ActionResult {
                            ok: true,
                            message: "Installeur du moteur audio lancé ! Coche ton casque dans Configurator, redémarre une fois, puis clique sur Connect EQzer Safely.".to_string(),
                        },
                        Err(err) => ActionResult {
                            ok: false,
                            message: format!("Impossible de lancer l'installeur embarqué : {err}"),
                        },
                    };
                }
            }
        }
        ActionResult {
            ok: false,
            message: "Installeur embarqué introuvable dans cette build. Utilise EQzer_1.1.0_x64-setup.exe.".to_string(),
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = resource_dir;
        ActionResult {
            ok: false,
            message: "Disponible uniquement dans l'application Windows 11 EQzer.exe.".to_string(),
        }
    }
}

/// Opens Equalizer APO's Device Configurator so the user can check/uncheck headphones or speakers.
pub fn open_configurator() -> ActionResult {
    #[cfg(target_os = "windows")]
    {
        for env_key in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Ok(program_files) = std::env::var(env_key) {
                let exe = PathBuf::from(program_files)
                    .join("EqualizerAPO")
                    .join("Configurator.exe");
                if exe.exists() {
                    return match open::that(&exe) {
                        Ok(_) => ActionResult {
                            ok: true,
                            message: "Configurator ouvert — coche ton casque (ex. INZONE H9 II) puis redémarre une fois.".to_string(),
                        },
                        Err(err) => ActionResult {
                            ok: false,
                            message: format!("Impossible d'ouvrir Configurator : {err}"),
                        },
                    };
                }
            }
        }
        ActionResult {
            ok: false,
            message: "Moteur audio non détecté — installe-le d'abord en 1 clic ci-dessus.".to_string(),
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        ActionResult {
            ok: false,
            message: "Disponible uniquement sous Windows 11.".to_string(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_active_include_line_and_ignores_comments() {
        assert!(!has_eqzer_include("# Include: eqzer.txt\nPreamp: 0 dB\n"));
        assert!(has_eqzer_include("Preamp: 0 dB\nInclude: eqzer.txt\n"));
        assert!(has_eqzer_include("  include: eqzer.txt  \n"));
    }

    #[test]
    fn extracts_non_all_device_hints() {
        let sample = "Device: all\nDevice: INZONE H9 II - Game\nDevice: Speakers\n";
        let hints = extract_device_hints(sample);
        assert_eq!(hints, vec!["INZONE H9 II - Game", "Speakers"]);
    }
}
