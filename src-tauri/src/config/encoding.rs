use encoding_rs::WINDOWS_1252;

/// Decodes an Equalizer APO text file handling UTF-8 (with or without BOM),
/// UTF-16LE/BE (with BOM), and true Windows-1252 (CP1252) without corrupting 0x80..=0x9F.
pub fn decode_apo_text_bytes(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8_lossy(&bytes[3..]).into_owned();
    }
    if bytes.starts_with(&[0xFF, 0xFE]) && bytes.len() >= 2 {
        let u16s: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        return String::from_utf16_lossy(&u16s);
    }
    if bytes.starts_with(&[0xFE, 0xFF]) && bytes.len() >= 2 {
        let u16s: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_be_bytes([c[0], c[1]]))
            .collect();
        return String::from_utf16_lossy(&u16s);
    }
    if let Ok(utf8) = std::str::from_utf8(bytes) {
        return utf8.to_string();
    }
    let (decoded, _, _) = WINDOWS_1252.decode(bytes);
    decoded.into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_true_windows_1252_characters() {
        // 0x80 = €, 0x92 = ’, 0x9C = œ in Windows-1252
        let bytes = [b'P', b'r', b'i', b'x', b' ', 0x80, b' ', 0x92, b' ', 0x9C];
        let decoded = decode_apo_text_bytes(&bytes);
        assert_eq!(decoded, "Prix € ’ œ");
    }

    #[test]
    fn decodes_utf16le_bom_and_utf8_bom() {
        let mut utf16 = vec![0xFF, 0xFE];
        for cu in "Include: eqzer.txt".encode_utf16() {
            utf16.extend_from_slice(&cu.to_le_bytes());
        }
        assert_eq!(decode_apo_text_bytes(&utf16), "Include: eqzer.txt");

        let utf8_bom = b"\xEF\xBB\xBFInclude: eqzer.txt";
        assert_eq!(decode_apo_text_bytes(utf8_bom), "Include: eqzer.txt");
    }
}
