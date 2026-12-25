# Changelog

All notable changes to **EQzer** are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

## [1.5.0] - 2026-12-25

### Security & Supply Chain
- Pinned and verified the SHA-256 hash (`7403BE7427BBE1936A40DDED082829B6E217FC4F5990FEE5CBA501F0AE055AFA`) of `EqualizerAPO-x64-1.4.2.exe` in `.github/workflows/build-windows.yml` over TLS 1.2+.
- Enabled a strict Content Security Policy (CSP) in `src-tauri/tauri.conf.json` and bundled `IBM Plex Sans` & `IBM Plex Mono` locally via `@fontsource` (zero Google Fonts CDN calls).
- Added strict allowlist validation in Rust (`src-tauri/src/config/validator.rs`) for `eqzer.txt`, blocking `VSTPlugin:`, `Include:`, and arbitrary directives from reaching `Audiosrv`.
- Replaced nested `powershell.exe -ExecutionPolicy Bypass` elevation calls with native Win32 APIs (`SetNamedSecurityInfoW` scoped strictly to the current user SID, `OpenSCManagerW` / `ControlService` / `StartServiceW`, `TokenElevation`, and `ShellExecuteExW`).
- Validated external URLs via `url::Url` + HTTPS domain allowlist in `spawn_blocking`.

### Audio & DSP
- Delivered true **Parametric EQ** editing: drag Frequency (X) and Gain (Y), scroll wheel for Q, double-click canvas to add bands (up to 31), and full numeric `BandInspector` supporting `PK`, `LS`, `HS`, `HP`, `LP`, `NO`, `BP`, `AP` and per-band `L`/`R`/`L+R` channel routing.
- Fixed **Double-EQ** in `AuditionEngine`: Web Audio filters now automatically bypass when Equalizer APO is active on Windows.
- Fixed Web Audio shelving math divergence by using `IIRFilterNode` with exact RBJ coefficients from `dsp.ts`.
- Upgraded `AuditionEngine` with APO-aligned DSP order, smooth 20 ms ramps, stereo Pink Noise, White Noise, adjustable Pure Sine, Log Sine Sweep, Audio File transport (Play/Pause/Seek), Solo Band mode, and live RTA FFT + VU meter.
- Expanded Auto-Headroom safety margin to 1.0 dB (configurable) with 512-point peak detection and Windows 11 `CAudioLimiter` clipping warnings.
- Computed exact non-clipping preamps for all built-in presets, removed orphan `presets/*.txt` files, separated individual headphone models with true parametric Q values, and added a genuine 75 Hz High-Pass filter for `hw-laptop-rescue`.

### Desktop Experience, UI/UX & Accessibility
- Unified branding with a single anti-aliased vector logotype (`EqzerLogo`, favicon, and multi-resolution 16–256px `icon.ico`).
- Added native Light / Dark / System theme support with WCAG 2.1 AA (≥ 4.5:1) contrast tokens and Tailwind v4 `@theme`.
- Added integrated frameless Fluent titlebar (`data-tauri-drag-region`), `tauri-plugin-single-instance`, `tauri-plugin-autostart`, `tauri-plugin-log`, Close-to-Tray interception, and rich System Tray menu.
- Added Undo/Redo (`Ctrl+Z`/`Ctrl+Y`), isolated A/B slots with Loudness Match, multi-device simultaneous APO profiles, per-app Auto-Switch rules, and full Custom Preset CRUD + AutoEQ/REW/Peace/GraphicEQ/JSON import & export.
- Added focus-trapped modals (`ModalDialog`), global `:focus-visible`, `prefers-reduced-motion`, ARIA-compliant preset rows, and responsive `960×640` layout.

### Architecture, Tooling & Governance
- Decomposed monolithic `App.tsx`, `SetupModal.tsx`, and `apo.rs` into focused modules, Zustand store (`useEqStore`), validated `tauriBridge`, versioned v2 persistence, and `ErrorBoundary`.
- Added ESLint 9 + Prettier, `cargo clippy` + `cargo fmt`, `windows-latest` CI matrix, React Testing Library + bridge tests, `LICENSE`, `SECURITY.md`, `CONTRIBUTING.md`, and `dependabot.yml`.

## [1.4.0] - 2026-12-20
- Windows 11 APO diagnostics/fixes, acoustic lab redesign, responsiveness improvements, and 57 initial unit tests.

## [1.3.0] - 2026-12-15
- Expanded preset library with gaming, music, hardware, and utility curves.

## [1.2.0] - 2026-12-10
- Fixed `LSC`/`HSC` filter syntax, defaulted Target to `all`, and surfaced APO sync errors.
