use crate::error::AppError;

pub const MAX_EQZER_CONFIG_BYTES: usize = 64 * 1024;

/// Strictly validates every line of `eqzer.txt` against an allowlist of safe Equalizer APO
/// directives. Explicitly blocks dangerous directives such as `VSTPlugin:`, `Include:`,
/// `Convolution:`, `Eval:`, `If:`, or arbitrary commands that could load DLLs into `Audiosrv`.
pub fn validate_eqzer_config(content: &str) -> Result<(), AppError> {
    if content.len() > MAX_EQZER_CONFIG_BYTES {
        return Err(AppError::InvalidConfig(format!(
            "Configuration exceeds maximum allowed size of {} bytes.",
            MAX_EQZER_CONFIG_BYTES
        )));
    }

    if content.bytes().any(|b| b == 0) {
        return Err(AppError::InvalidConfig(
            "Configuration contains invalid NUL bytes.".to_string(),
        ));
    }

    for (line_idx, raw_line) in content.lines().enumerate() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }

        let Some((directive, value)) = trimmed.split_once(':') else {
            return Err(AppError::InvalidConfig(format!(
                "Line {}: malformed directive (missing ':').",
                line_idx + 1
            )));
        };

        let key = directive.trim();
        let val = value.trim();

        let allowed = if key.eq_ignore_ascii_case("Device")
            || key.eq_ignore_ascii_case("Channel")
            || key.eq_ignore_ascii_case("Preamp")
            || key.eq_ignore_ascii_case("GraphicEQ")
        {
            !val.is_empty()
        } else if let Some(rest) = key
            .strip_prefix("Filter")
            .or_else(|| key.strip_prefix("filter"))
        {
            let suffix = rest.trim();
            (suffix.is_empty() || suffix.chars().all(|c| c.is_ascii_digit())) && !val.is_empty()
        } else {
            false
        };

        if !allowed {
            return Err(AppError::InvalidConfig(format!(
                "Line {}: directive '{}' is not permitted in eqzer.txt.",
                line_idx + 1,
                key
            )));
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_valid_parametric_and_multidevice_config() {
        let valid = "\
# EQzer Config
Device: Studio Headphones
Channel: all
Preamp: -4.2 dB

Filter 1: ON LSC Fc 31.5 Hz Gain 3.5 dB Q 0.71
Filter 2: ON HPQ Fc 75 Hz Q 0.71
Channel: L
Filter 3: ON PK Fc 1000 Hz Gain -1.5 dB Q 2.00
";
        assert!(validate_eqzer_config(valid).is_ok());
    }

    #[test]
    fn rejects_vstplugin_and_include_injection() {
        let evil_vst = "Device: all\nVSTPlugin: Library C:\\evil\\payload.dll\n";
        assert!(validate_eqzer_config(evil_vst).is_err());

        let evil_include = "Include: C:\\Users\\Public\\evil.txt\n";
        assert!(validate_eqzer_config(evil_include).is_err());
    }

    #[test]
    fn rejects_oversized_or_nul_payloads() {
        let huge = "#".repeat(MAX_EQZER_CONFIG_BYTES + 1);
        assert!(validate_eqzer_config(&huge).is_err());
        assert!(validate_eqzer_config("Device: all\0\n").is_err());
    }
}
