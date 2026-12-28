use crate::error::AppError;

pub const MAX_EQZER_CONFIG_BYTES: usize = 64 * 1024;
pub const MAX_EQZER_CONFIG_LINES: usize = 512;
const MAX_DEVICE_SELECTOR_LEN: usize = 256;
const MIN_PREAMP_DB: f64 = -40.0;
const MAX_PREAMP_DB: f64 = 24.0;
const MIN_FREQ_HZ: f64 = 10.0;
const MAX_FREQ_HZ: f64 = 96_000.0;
const MIN_GAIN_DB: f64 = -40.0;
const MAX_GAIN_DB: f64 = 40.0;
const MIN_Q: f64 = 0.05;
const MAX_Q: f64 = 50.0;

const ALLOWED_CHANNELS: &[&str] = &[
    "all", "l", "r", "c", "lfe", "rl", "rr", "sl", "sr", "1", "2", "3", "4", "5", "6", "7", "8",
];

const ALLOWED_FILTER_TYPES: &[&str] = &[
    "pk", "ls", "lsc", "lsq", "hs", "hsc", "hsq", "hp", "hpq", "lp", "lpq", "no", "bp", "ap",
];

fn has_forbidden_chars(s: &str) -> bool {
    s.chars().any(|c| {
        c == '`'
            || (c.is_control() && c != '\t' && c != '\r' && c != '\n')
            || matches!(c, '\u{2028}' | '\u{2029}')
    })
}

fn parse_finite_in_range(raw: &str, min: f64, max: f64) -> Option<f64> {
    let val: f64 = raw.parse().ok()?;
    if val.is_finite() && (min..=max).contains(&val) {
        Some(val)
    } else {
        None
    }
}

fn validate_preamp_value(val: &str) -> Result<(), &'static str> {
    let tokens: Vec<&str> = val.split_whitespace().collect();
    if tokens.len() == 2 && tokens[1].eq_ignore_ascii_case("dB") {
        parse_finite_in_range(tokens[0], MIN_PREAMP_DB, MAX_PREAMP_DB)
            .map(|_| ())
            .ok_or("Preamp value out of safe range (-40..+24 dB).")
    } else if tokens.len() == 1 {
        let lower = tokens[0].to_ascii_lowercase();
        let num = lower
            .strip_suffix("db")
            .ok_or("Preamp directive must specify dB units.")?;
        parse_finite_in_range(num, MIN_PREAMP_DB, MAX_PREAMP_DB)
            .map(|_| ())
            .ok_or("Preamp value out of safe range (-40..+24 dB).")
    } else {
        Err("Malformed Preamp directive.")
    }
}

fn validate_channel_value(val: &str) -> Result<(), &'static str> {
    let tokens: Vec<&str> = val.split_whitespace().collect();
    if tokens.is_empty() || tokens.len() > 8 {
        return Err("Invalid Channel token count.");
    }
    for tok in tokens {
        let lower = tok.to_ascii_lowercase();
        if !ALLOWED_CHANNELS.contains(&lower.as_str()) {
            return Err("Channel token is not in allowlist.");
        }
    }
    Ok(())
}

fn validate_device_value(val: &str) -> Result<(), &'static str> {
    if val.is_empty() || val.len() > MAX_DEVICE_SELECTOR_LEN {
        return Err("Device selector is empty or exceeds maximum length.");
    }
    Ok(())
}

fn validate_filter_value(val: &str) -> Result<(), &'static str> {
    let tokens: Vec<&str> = val.split_whitespace().collect();
    if tokens.len() < 4 {
        return Err("Filter directive is incomplete.");
    }
    if !(tokens[0].eq_ignore_ascii_case("ON") || tokens[0].eq_ignore_ascii_case("OFF")) {
        return Err("Filter state must be ON or OFF.");
    }
    let ftype = tokens[1].to_ascii_lowercase();
    if !ALLOWED_FILTER_TYPES.contains(&ftype.as_str()) {
        return Err("Filter type is not in allowlist.");
    }

    let mut i = 2;
    let mut saw_fc = false;

    // Optional shelf slope immediately after LS/HS (e.g., `LS 12 dB Fc ...`)
    if (ftype == "ls" || ftype == "hs")
        && i + 1 < tokens.len()
        && tokens[i + 1].eq_ignore_ascii_case("dB")
        && parse_finite_in_range(tokens[i], 1.0, 24.0).is_some()
    {
        i += 2;
    }

    while i < tokens.len() {
        let param = tokens[i].to_ascii_lowercase();
        match param.as_str() {
            "fc" => {
                if i + 2 >= tokens.len() || !tokens[i + 2].eq_ignore_ascii_case("Hz") {
                    return Err("Malformed Fc frequency parameter.");
                }
                parse_finite_in_range(tokens[i + 1], MIN_FREQ_HZ, MAX_FREQ_HZ)
                    .ok_or("Filter Fc frequency out of safe range (10..96000 Hz).")?;
                saw_fc = true;
                i += 3;
            }
            "gain" => {
                if i + 2 >= tokens.len() || !tokens[i + 2].eq_ignore_ascii_case("dB") {
                    return Err("Malformed Gain parameter.");
                }
                parse_finite_in_range(tokens[i + 1], MIN_GAIN_DB, MAX_GAIN_DB)
                    .ok_or("Filter Gain out of safe range (-40..+40 dB).")?;
                i += 3;
            }
            "q" => {
                if i + 1 >= tokens.len() {
                    return Err("Malformed Q parameter.");
                }
                parse_finite_in_range(tokens[i + 1], MIN_Q, MAX_Q)
                    .ok_or("Filter Q out of safe range (0.05..50.0).")?;
                i += 2;
            }
            "bwoct" => {
                if i + 1 >= tokens.len() {
                    return Err("Malformed BWOct parameter.");
                }
                parse_finite_in_range(tokens[i + 1], 0.05, 10.0)
                    .ok_or("Filter BWOct out of safe range (0.05..10.0).")?;
                i += 2;
            }
            _ => return Err("Unexpected token in Filter directive."),
        }
    }

    if !saw_fc {
        return Err("Filter directive is missing Fc frequency.");
    }
    Ok(())
}

fn validate_graphic_eq_value(val: &str) -> Result<(), &'static str> {
    let mut pair_count = 0usize;
    for pair in val.split(';') {
        let trimmed = pair.trim();
        if trimmed.is_empty() {
            continue;
        }
        let parts: Vec<&str> = trimmed.split_whitespace().collect();
        if parts.len() != 2 {
            return Err("Malformed GraphicEQ frequency/gain pair.");
        }
        parse_finite_in_range(parts[0], MIN_FREQ_HZ, MAX_FREQ_HZ)
            .ok_or("GraphicEQ frequency out of safe range.")?;
        parse_finite_in_range(parts[1], MIN_GAIN_DB, MAX_GAIN_DB)
            .ok_or("GraphicEQ gain out of safe range.")?;
        pair_count += 1;
        if pair_count > 256 {
            return Err("GraphicEQ exceeds maximum 256 points.");
        }
    }
    if pair_count == 0 {
        return Err("GraphicEQ contains no valid points.");
    }
    Ok(())
}

/// Strictly validates every line and directive value of `eqzer.txt` against an allowlist of safe
/// Equalizer APO directives and bounded acoustic parameters. Explicitly blocks `VSTPlugin:`,
/// `Include:`, `Convolution:`, `Eval:`, `If:`, backtick expressions, control chars, and
/// extreme hearing/hardware-damaging gain values.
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

    if has_forbidden_chars(content) {
        return Err(AppError::InvalidConfig(
            "Configuration contains forbidden control characters or expression delimiters."
                .to_string(),
        ));
    }

    let mut line_count = 0usize;
    for (line_idx, raw_line) in content.lines().enumerate() {
        line_count += 1;
        if line_count > MAX_EQZER_CONFIG_LINES {
            return Err(AppError::InvalidConfig(format!(
                "Configuration exceeds maximum allowed {MAX_EQZER_CONFIG_LINES} lines."
            )));
        }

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
        let key_lower = key.to_ascii_lowercase();

        let validation = if key_lower == "device" {
            validate_device_value(val)
        } else if key_lower == "channel" {
            validate_channel_value(val)
        } else if key_lower == "preamp" {
            validate_preamp_value(val)
        } else if key_lower == "graphiceq" {
            validate_graphic_eq_value(val)
        } else if let Some(rest) = key_lower.strip_prefix("filter") {
            let suffix = rest.trim();
            if suffix.is_empty() || suffix.chars().all(|c| c.is_ascii_digit()) {
                validate_filter_value(val)
            } else {
                Err("Malformed Filter directive key.")
            }
        } else {
            return Err(AppError::InvalidConfig(format!(
                "Line {}: directive '{}' is not permitted in eqzer.txt.",
                line_idx + 1,
                key
            )));
        };

        if let Err(reason) = validation {
            return Err(AppError::InvalidConfig(format!(
                "Line {}: {}",
                line_idx + 1,
                reason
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
FILTER 3: ON PK Fc 1000 Hz Gain -1.5 dB Q 2.00
GraphicEQ: 25 -1.5; 100 2.0; 1000 -1.0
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
    fn rejects_expression_backticks_extreme_gains_and_malformed_values() {
        // Inline expression backtick injection
        assert!(validate_eqzer_config("Device: `calc.exe`\n").is_err());
        assert!(validate_eqzer_config("Preamp: `1+1` dB\n").is_err());
        // Extreme hearing-damaging gains
        assert!(validate_eqzer_config("Preamp: +100 dB\n").is_err());
        assert!(validate_eqzer_config("Filter 1: ON PK Fc 1000 Hz Gain +999 dB Q 1.41\n").is_err());
        // NaN / Inf / invalid channel / arbitrary filter tokens
        assert!(validate_eqzer_config("Preamp: NaN dB\n").is_err());
        assert!(validate_eqzer_config("Channel: L; Include: evil.txt\n").is_err());
        assert!(validate_eqzer_config("Filter 1: ON PK Fc 1000 Hz EVIL payload\n").is_err());
    }

    #[test]
    fn rejects_oversized_or_nul_or_control_payloads() {
        let huge = "#".repeat(MAX_EQZER_CONFIG_BYTES + 1);
        assert!(validate_eqzer_config(&huge).is_err());
        assert!(validate_eqzer_config("Device: all\0\n").is_err());
        assert!(validate_eqzer_config("Device: all\x1b[31m\n").is_err());
    }
}
