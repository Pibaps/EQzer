use serde::Serialize;
use thiserror::Error;

/// Structured, strongly-typed backend errors serialized across the Tauri IPC boundary.
#[derive(Debug, Error, Serialize)]
#[serde(tag = "code", content = "details")]
pub enum AppError {
    #[cfg_attr(target_os = "windows", allow(dead_code))]
    #[error("Unsupported operating system: {0}")]
    UnsupportedOs(String),

    #[error("Equalizer APO is not installed: {0}")]
    ApoNotInstalled(String),

    #[error("Permission denied: {0}")]
    PermissionDenied(String),

    #[error("Invalid configuration: {0}")]
    InvalidConfig(String),

    #[error("Invalid URL: {0}")]
    InvalidUrl(String),

    #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
    #[error("Elevation cancelled or failed: {0}")]
    ElevationFailed(String),

    #[error("I/O error: {0}")]
    Io(String),

    #[error("Internal error: {0}")]
    Internal(String),
}

impl From<std::io::Error> for AppError {
    fn from(err: std::io::Error) -> Self {
        if err.kind() == std::io::ErrorKind::PermissionDenied {
            AppError::PermissionDenied(err.to_string())
        } else {
            AppError::Io(err.to_string())
        }
    }
}
