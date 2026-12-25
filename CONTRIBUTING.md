# Contributing to EQzer

Thank you for your interest in contributing to EQzer!

## Development Prerequisites

- **Node.js 22+** (`npm`)
- **Rust stable toolchain** (managed automatically via `rust-toolchain.toml` with `rustfmt` and `clippy`)
- On Linux: `libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev pkg-config`
- On Windows 11: Visual Studio C++ Build Tools + WebView2 Runtime

## Local Commands

```bash
npm ci
npm run dev          # Vite frontend dev server
npm run lint         # ESLint 9 (TS, React Hooks, jsx-a11y)
npm run typecheck    # TypeScript strict check
npm test             # Vitest unit & component tests
npm run test:coverage
npm run check:version

# Rust backend
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
```

## Pull Request Guidelines

1. Keep changes focused and modular.
2. Ensure all frontend lints, typechecks, Vitest tests, `cargo fmt`, `cargo clippy`, and `cargo test` pass.
3. For DSP or preset changes, verify that zero built-in presets clip (`src/data/__tests__/presets.test.ts`).
4. Update `CHANGELOG.md` for user-facing changes.
