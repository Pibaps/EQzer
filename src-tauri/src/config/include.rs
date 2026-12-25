use std::fs;
use std::path::Path;

use crate::config::encoding::decode_apo_text_bytes;
use crate::config::writer::atomic_write_file;
use crate::error::AppError;

pub const INCLUDE_LINE: &str = "Include: eqzer.txt";

/// Checks whether a config.txt content already has an active `Include: eqzer.txt` line.
pub fn has_eqzer_include(content: &str) -> bool {
    content.lines().any(|line| {
        let trimmed = line.trim();
        !trimmed.starts_with('#')
            && trimmed.to_ascii_lowercase().starts_with("include:")
            && trimmed.to_ascii_lowercase().contains("eqzer.txt")
    })
}

/// Non-intrusive directory writability check that avoids creating probe files inside the
/// Equalizer APO watched folder (preventing spurious `Audiosrv` reloads).
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn is_config_dir_writable(config_dir: &Path) -> bool {
    if !config_dir.exists() {
        return false;
    }
    let eqzer_path = config_dir.join("eqzer.txt");
    if eqzer_path.exists() {
        return fs::OpenOptions::new().write(true).open(&eqzer_path).is_ok();
    }
    let main_cfg = config_dir.join("config.txt");
    if main_cfg.exists() {
        return fs::OpenOptions::new().write(true).open(&main_cfg).is_ok();
    }
    fs::metadata(config_dir)
        .map(|m| !m.permissions().readonly())
        .unwrap_or(false)
}

/// Installs `Include: eqzer.txt` in `config.txt` safely, preserving a bit-exact byte copy
/// (`fs::copy`) backup in `config.eqzer.bak` before any modification.
pub fn install_include_in_dir(config_dir: &Path) -> Result<String, AppError> {
    let cfg_path = config_dir.join("config.txt");
    let backup_path = config_dir.join("config.eqzer.bak");
    let eqzer_path = config_dir.join("eqzer.txt");

    if !eqzer_path.exists() {
        atomic_write_file(
            &eqzer_path,
            "# EQzer initialized — awaiting active preset.\r\n",
        )?;
    }

    if cfg_path.exists() {
        if !backup_path.exists() {
            // Bit-for-bit backup preserves original UTF-16/CP1252 encoding
            fs::copy(&cfg_path, &backup_path)?;
        }
        let raw_bytes = fs::read(&cfg_path)?;
        let decoded = decode_apo_text_bytes(&raw_bytes);
        if has_eqzer_include(&decoded) {
            return Ok("EQzer is already connected to Equalizer APO.".to_string());
        }

        // Remove stock Equalizer APO -6 dB demo preamp if untouched
        let cleaned_lines: Vec<&str> = decoded
            .lines()
            .filter(|line| {
                let t = line.trim();
                !(t.eq_ignore_ascii_case("Preamp: -6 dB")
                    || t.eq_ignore_ascii_case("Include: example.txt")
                    || t.eq_ignore_ascii_case("GraphicEQ: 25 0; 40 0; 63 0; 100 0; 160 0; 250 0; 400 0; 630 0; 1000 0; 1600 0; 2500 0; 4000 0; 6300 0; 10000 0; 16000 0"))
            })
            .collect();

        let mut next = cleaned_lines.join("\r\n");
        if !next.is_empty() && !next.ends_with("\r\n") {
            next.push_str("\r\n");
        }
        next.push_str(INCLUDE_LINE);
        next.push_str("\r\n");
        atomic_write_file(&cfg_path, &next)?;
    } else {
        atomic_write_file(&cfg_path, &format!("{INCLUDE_LINE}\r\n"))?;
    }

    Ok("EQzer connected to Equalizer APO (backup saved to config.eqzer.bak).".to_string())
}

/// Safely removes `Include: eqzer.txt` from `config.txt` without deleting other user rules.
pub fn remove_include_in_dir(config_dir: &Path) -> Result<String, AppError> {
    let cfg_path = config_dir.join("config.txt");
    if !cfg_path.exists() {
        return Ok("No Equalizer APO config.txt found — nothing to disconnect.".to_string());
    }
    let raw_bytes = fs::read(&cfg_path)?;
    let decoded = decode_apo_text_bytes(&raw_bytes);
    let kept: Vec<&str> = decoded
        .lines()
        .filter(|line| {
            let t = line.trim().to_ascii_lowercase();
            !(t.starts_with("include:") && t.contains("eqzer.txt"))
        })
        .collect();
    let mut next = kept.join("\r\n");
    if !next.is_empty() {
        next.push_str("\r\n");
    }
    atomic_write_file(&cfg_path, &next)?;
    Ok("EQzer disconnected cleanly from Equalizer APO.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn installs_creates_exact_backup_and_removes_include() {
        let dir = tempfile::tempdir().unwrap();
        let cfg = dir.path().join("config.txt");
        let original_bytes = b"Preamp: -6 dB\r\nInclude: example.txt\r\n# User custom note\r\n";
        fs::write(&cfg, original_bytes).unwrap();

        install_include_in_dir(dir.path()).unwrap();

        // Backup must match original bytes bit-for-bit
        let bak_bytes = fs::read(dir.path().join("config.eqzer.bak")).unwrap();
        assert_eq!(bak_bytes, original_bytes);

        let after_install = fs::read_to_string(&cfg).unwrap();
        assert!(has_eqzer_include(&after_install));
        assert!(after_install.contains("# User custom note"));
        assert!(!after_install.contains("Preamp: -6 dB"));

        remove_include_in_dir(dir.path()).unwrap();
        let after_remove = fs::read_to_string(&cfg).unwrap();
        assert!(!has_eqzer_include(&after_remove));
        assert!(after_remove.contains("# User custom note"));
    }
}
