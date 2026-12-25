# Security Policy

## Supported Versions

| Version | Supported |
| ------- | --------- |
| 1.5.x   | Yes       |
| < 1.5.0 | No        |

## Security Architecture

EQzer interacts with Windows 11 audio configuration files and optional UAC elevation. To minimize risk:

- **Strict CSP**: WebView2 enforces a strict Content Security Policy with zero external font/script CDNs.
- **Allowlisted APO Output**: Every write to `eqzer.txt` is validated in Rust (`src-tauri/src/config/validator.rs`) to allow only safe EQ directives (`Device`, `Channel`, `Preamp`, `Filter`, `GraphicEQ`) and reject `VSTPlugin:` or `Include:` injections.
- **Least-Privilege ACLs**: Permission repair uses native Win32 `SetNamedSecurityInfoW` scoped strictly to the current user's SID rather than `Authenticated Users`.
- **Supply Chain Integrity**: The bundled Equalizer APO installer is verified against a pinned SHA-256 hash over TLS 1.2+ during CI builds.

## Reporting a Vulnerability

If you discover a security vulnerability in EQzer, please **do not** open a public GitHub issue.
Instead, use GitHub's private **Security Advisories** ("Report a vulnerability" in the Security tab of this repository) with:
- A clear description of the issue and affected component
- Steps to reproduce or proof of concept
- Any suggested mitigation

We aim to acknowledge reports within 48 hours and provide a fix timeline promptly.
