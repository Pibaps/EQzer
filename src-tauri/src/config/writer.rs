use std::io::Write;
use std::path::Path;
use std::sync::Mutex;
use std::thread;
use std::time::Duration;
use tempfile::NamedTempFile;

use crate::error::AppError;

static WRITE_LOCK: Mutex<()> = Mutex::new(());

/// Atomically writes `content` to `target_path` using a unique `NamedTempFile` in the same
/// directory, `sync_all()`, and `persist()` with exponential backoff retry on transient Windows
/// sharing violations (when `Audiosrv` is simultaneously reading `eqzer.txt`).
/// Never falls back to destructive in-place truncation.
pub fn atomic_write_file(target_path: &Path, content: &str) -> Result<(), AppError> {
    let _guard = WRITE_LOCK
        .lock()
        .map_err(|_| AppError::Internal("Write lock poisoned".to_string()))?;

    let parent = target_path.parent().ok_or_else(|| {
        AppError::Io(format!(
            "Target path has no parent directory: {}",
            target_path.display()
        ))
    })?;

    let mut last_err: Option<std::io::Error> = None;

    for attempt in 0..5u32 {
        let mut tmp = NamedTempFile::new_in(parent)?;
        tmp.write_all(content.as_bytes())?;
        tmp.as_file().sync_all()?;

        match tmp.persist(target_path) {
            Ok(_) => return Ok(()),
            Err(persist_err) => {
                let io_err = persist_err.error;
                let retryable = matches!(
                    io_err.kind(),
                    std::io::ErrorKind::PermissionDenied | std::io::ErrorKind::WouldBlock
                ) || io_err.raw_os_error() == Some(32) // ERROR_SHARING_VIOLATION
                  || io_err.raw_os_error() == Some(33); // ERROR_LOCK_VIOLATION
                last_err = Some(io_err);
                if retryable && attempt < 4 {
                    thread::sleep(Duration::from_millis(20 * (1u64 << attempt)));
                    continue;
                }
                break;
            }
        }
    }

    Err(AppError::from(last_err.unwrap_or_else(|| {
        std::io::Error::other("Atomic persist failed")
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn atomically_writes_and_replaces_target_file() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("eqzer.txt");
        atomic_write_file(&target, "Device: all\r\nPreamp: -2.0 dB\r\n").unwrap();
        assert_eq!(
            std::fs::read_to_string(&target).unwrap(),
            "Device: all\r\nPreamp: -2.0 dB\r\n"
        );

        atomic_write_file(&target, "Device: all\r\nPreamp: -4.0 dB\r\n").unwrap();
        assert_eq!(
            std::fs::read_to_string(&target).unwrap(),
            "Device: all\r\nPreamp: -4.0 dB\r\n"
        );
    }
}
