use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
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
    pub is_default: bool,
    pub sample_rate: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionResult {
    pub ok: bool,
    pub message: String,
}

impl ActionResult {
    pub fn ok(message: impl Into<String>) -> Self {
        Self {
            ok: true,
            message: message.into(),
        }
    }
}
