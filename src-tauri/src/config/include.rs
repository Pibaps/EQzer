use std::fs;
use std::path::Path;

use crate::config::encoding::decode_apo_text_bytes;
use crate::config::writer::atomic_write_file;
use crate::error::AppError;

pub const INCLUDE_LINE: &str = "Include: eqzer.txt";

/// Returns true only when `line` is an active (non-commented) `Include:` directive whose exact
/// target filename is `eqzer.txt` (case-insensitive, optionally quoted or path-prefixed).
/// Avoids false positives on files like `my_eqzer.txt` or `eqzer.txt.bak`.
pub fn is_eqzer_include_line(line: &str) -> bool {
    let trimmed = line.trim();
    if trimmed.is_empty() || trimmed.starts_with('#') {
        return false;
    }
    let Some((directive, raw_target)) = trimmed.split_once(':') else {
        return false;
    };
    if !directive.trim().eq_ignore_ascii_case("include") {
        return false;
    }
    let target = raw_target
        .trim()
        .trim_matches('"')
        .trim_matches('\'')
        .trim();
    let filename = target.rsplit(['\\', '/']).next().unwrap_or(target).trim();
    filename.eq_ignore_ascii_case("eqzer.txt")
}

/// Checks whether a config.txt content already has an active `Include: eqzer.txt` line.
pub fn has_eqzer_include(content: &str) -> bool {
    content.lines().any(is_eqzer_include_line)
}

fn is_stock_apo_template(content: &str) -> bool {
    content.lines().any(|line| {
        let t = line.trim();
        t.eq_ignore_ascii_case("Include: example.txt")
            || t.eq_ignore_ascii_case(
                "GraphicEQ: 25 0; 40 0; 63 0; 100 0; 160 0; 250 0; 400 0; 630 0; 1000 0; 1600 0; 2500 0; 4000 0; 6300 0; 10000 0; 16000 0",
            )
    })
}

fn ensure_not_symlink(path: &Path) -> Result<(), AppError> {
    if let Ok(meta) = fs::symlink_metadata(path) {
        if meta.file_type().is_symlink() {
            return Err(AppError::PermissionDenied(format!(
                "Refusing to modify symbolic link: {}",
                path.display()
            )));
        }
    }
    Ok(())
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

    #[cfg(target_os = "windows")]
    {
        // Check actual NTFS DACL `FILE_ADD_FILE` (0x0002) on the directory handle without
        // creating any file on disk (metadata().readonly() does NOT reflect NTFS ACLs!).
        use std::os::windows::ffi::OsStrExt;
        use windows::core::PCWSTR;
        use windows::Win32::Foundation::{CloseHandle, HANDLE};
        use windows::Win32::Storage::FileSystem::{
            CreateFileW, FILE_ADD_FILE, FILE_FLAG_BACKUP_SEMANTICS, FILE_SHARE_DELETE,
            FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
        };

        let wide: Vec<u16> = config_dir
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        unsafe {
            let handle = CreateFileW(
                PCWSTR(wide.as_ptr()),
                FILE_ADD_FILE.0,
                FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                None,
                OPEN_EXISTING,
                FILE_FLAG_BACKUP_SEMANTICS,
                HANDLE::default(),
            );
            match handle {
                Ok(h) => {
                    let _ = CloseHandle(h);
                    true
                }
                Err(_) => false,
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        fs::metadata(config_dir)
            .map(|m| !m.permissions().readonly())
            .unwrap_or(false)
    }
}

/// Installs `Include: eqzer.txt` in `config.txt` safely, preserving a bit-exact byte copy
/// (`fs::copy`) backup in `config.eqzer.bak` before any modification.
pub fn install_include_in_dir(config_dir: &Path) -> Result<String, AppError> {
    let cfg_path = config_dir.join("config.txt");
    let backup_path = config_dir.join("config.eqzer.bak");
    let eqzer_path = config_dir.join("eqzer.txt");

    ensure_not_symlink(&cfg_path)?;
    ensure_not_symlink(&eqzer_path)?;
    ensure_not_symlink(&backup_path)?;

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

        // Only remove stock Equalizer APO -6 dB demo preamp if the file matches the untouched
        // stock template (never strip an intentional user-authored `Preamp: -6 dB`).
        let strip_stock_demo = is_stock_apo_template(&decoded);
        let cleaned_lines: Vec<&str> = decoded
            .lines()
            .filter(|line| {
                if !strip_stock_demo {
                    return true;
                }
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
    ensure_not_symlink(&cfg_path)?;
    let raw_bytes = fs::read(&cfg_path)?;
    let decoded = decode_apo_text_bytes(&raw_bytes);
    let kept: Vec<&str> = decoded
        .lines()
        .filter(|line| !is_eqzer_include_line(line))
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
    fn exact_include_matching_avoids_false_positives() {
        assert!(is_eqzer_include_line("Include: eqzer.txt"));
        assert!(is_eqzer_include_line("  include: .\\EQZER.TXT "));
        assert!(is_eqzer_include_line(
            "Include: \"C:\\Program Files\\EqualizerAPO\\config\\eqzer.txt\""
        ));
        assert!(!is_eqzer_include_line("# Include: eqzer.txt"));
        assert!(!is_eqzer_include_line("Include: my_eqzer.txt"));
        assert!(!is_eqzer_include_line("Include: eqzer.txt.bak"));
    }

    #[test]
    fn installs_creates_exact_backup_and_removes_include() {
        let dir = tempfile::tempdir().unwrap();
        let cfg = dir.path().join("config.txt");
        let original_bytes =
            b"Preamp: -6 dB\r\nInclude: example.txt\r\nInclude: my_eqzer.txt\r\n# User custom note\r\n";
        fs::write(&cfg, original_bytes).unwrap();

        install_include_in_dir(dir.path()).unwrap();

        // Backup must match original bytes bit-for-bit
        let bak_bytes = fs::read(dir.path().join("config.eqzer.bak")).unwrap();
        assert_eq!(bak_bytes, original_bytes);

        let after_install = fs::read_to_string(&cfg).unwrap();
        assert!(has_eqzer_include(&after_install));
        assert!(after_install.contains("# User custom note"));
        assert!(after_install.contains("Include: my_eqzer.txt"));
        assert!(!after_install.contains("Preamp: -6 dB"));

        remove_include_in_dir(dir.path()).unwrap();
        let after_remove = fs::read_to_string(&cfg).unwrap();
        assert!(!has_eqzer_include(&after_remove));
        assert!(after_remove.contains("# User custom note"));
        // Must NOT remove unrelated user include
        assert!(after_remove.contains("Include: my_eqzer.txt"));
    }

    #[test]
    fn preserves_intentional_user_preamp_when_not_stock_template() {
        let dir = tempfile::tempdir().unwrap();
        let cfg = dir.path().join("config.txt");
        fs::write(
            &cfg,
            "Preamp: -6 dB\r\nFilter: ON PK Fc 100 Hz Gain 4 dB Q 1.41\r\n",
        )
        .unwrap();

        install_include_in_dir(dir.path()).unwrap();
        let after = fs::read_to_string(&cfg).unwrap();
        assert!(after.contains("Preamp: -6 dB"));
        assert!(has_eqzer_include(&after));
    }
}
