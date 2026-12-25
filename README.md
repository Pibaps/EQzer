# EQzer — Zero-Hijack Parametric Equalizer for Windows 11

**EQzer** is a native Windows 11 desktop parametric equalizer built with **Tauri v2**, **Rust**, **React 19**, and **TypeScript**. It drives **Equalizer APO** cleanly via a dedicated `Include: eqzer.txt` file without installing virtual audio cables or hijacking your Windows audio devices.

---

## Key Features

- **True Parametric Equalizer (up to 31 bands)**: Drag Frequency (X) and Gain (Y) directly on the interactive frequency response graph, scroll wheel for Q, double-click to add bands, or dial in exact values in the `BandInspector`.
- **8 Filter Types & Independent L/R Routing**: `PK` (Peaking), `LS` (Low Shelf), `HS` (High Shelf), `HP` (High-Pass 12 dB/oct), `LP` (Low-Pass 12 dB/oct), `NO` (Notch), `BP` (Band-Pass), and `AP` (All-Pass), with per-band `L+R` / `L` / `R` routing and L/R Balance.
- **Anti-Clipping Auto-Headroom**: 512-point RBJ biquad peak detection with configurable safety margin (default `1.0 dB`) to prevent Inter-Sample Peaks from triggering the Windows 11 `CAudioLimiter`.
- **Curated Acoustic Preset Library**: Zero-clipping built-in presets across **Headphone Models** (Sennheiser HD 600, HD 560S, Beyerdynamic DT 990 Pro, DT 770 Pro, Sony WH-1000XM5, Sony INZONE H9 II, ATH-M50x, AirPods Pro 2, HyperX Cloud), **Gaming**, **Music & Reference**, **Hardware**, and **Utility**.
- **AutoEQ / REW / Peace / GraphicEQ Import & Export**: Drag-and-drop or paste `.txt`, `.peace`, or `.json` files with automatic `LSQ`/`HSQ`, `BWOct`, and shelf slope conversion.
- **Multi-Device Profiles & Per-App Auto-Switch**: Run independent EQ curves simultaneously on different Windows outputs and automatically switch presets when launching games or apps.
- **Pro Audition Engine & Live RTA/VU Meter**: Stereo Pink Noise, White Noise, Pure Sine Tone, Log Sine Sweep, Warm Chord, and Local Audio File transport with exact `IIRFilterNode` parity and automatic Double-EQ bypass when Equalizer APO is active.
- **Native Windows 11 Integration**: Light / Dark / System theme, integrated Fluent titlebar, single-instance lock, Close-to-Tray with rich tray menu, optional Start with Windows (`--minimized`), and native Win32 permission/service tools (zero PowerShell scripts).

---

## Installation (Windows 11)

1. Download the latest **`EQzer_<version>_x64-setup.exe`** (or `.msi`) from [GitHub Releases](https://github.com/Pibaps/EQzer/releases) and verify its checksum against `SHA256SUMS.txt`.
2. Run the installer and launch **EQzer**.
3. If Equalizer APO is not yet installed on your PC, open **Audio Engine → Install Audio Engine** inside EQzer to launch the bundled, SHA-256-verified Equalizer APO 1.4.2 installer and select your playback devices.
4. Click **Connect EQzer Automatically** — EQzer creates a bit-exact backup (`config.eqzer.bak`) and appends `Include: eqzer.txt` cleanly.

---

## Project Structure

```text
EQzer/
├── index.html
├── package.json
├── rust-toolchain.toml
├── eslint.config.js
├── vite.config.ts
├── vitest.config.ts
├── scripts/
│   └── check-version-sync.mjs
├── src/
│   ├── App.tsx
│   ├── main.tsx
│   ├── index.css
│   ├── audio/          # RBJ DSP engine, APO generator/parser, AuditionEngine + tests
│   ├── bridge/         # Validated Tauri IPC bridge + preview mock + tests
│   ├── components/     # EqGraph, BandInspector, BandSliders, PresetLibrary, SetupModal, etc.
│   ├── data/           # Curated zero-clipping presets + tests
│   ├── hooks/          # useApoSync, useAudition, useKeyboardShortcuts, useToast
│   ├── services/       # Versioned v2 persistence & v1 migration
│   ├── store/          # Zustand store (A/B slots, Undo/Redo, multi-device, auto-switch)
│   └── types/          # Centralized DSP constants & TypeScript models
└── src-tauri/
    ├── Cargo.toml
    ├── tauri.conf.json
    ├── capabilities/
    ├── icons/
    └── src/
        ├── main.rs
        ├── commands.rs
        ├── error.rs
        ├── models.rs
        ├── tray.rs
        ├── config/     # encoding, allowlist validator, atomic writer, include manager
        └── windows/    # Win32 registry, Core Audio IMMDeviceEnumerator, native elevation
```

---

## Development

See [CONTRIBUTING.md](./CONTRIBUTING.md) for local setup, linting, testing, and build instructions.

## Security

See [SECURITY.md](./SECURITY.md) for our security architecture and vulnerability reporting process.

## License

MIT — see [LICENSE](./LICENSE).
