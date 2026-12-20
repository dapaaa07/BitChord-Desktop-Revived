# BitChord Desktop — Rust Rewrite (`rust-rewrite`)

Native Windows rewrite of **BitChord Desktop Revived** using **Rust + Tauri v2 + SolidJS**.

## Architecture
- `crates/bitchord-core` — Core models and lightweight `axum` local `StreamProxy` (range-aware HTTP proxy for WebView2 hardware `<audio>`/`<video>` streaming).
- `crates/bitchord-audio` — Pure-Rust `symphonia` audio probe/decoder, `cpal`/WASAPI device enumeration, and SVF `ParametricEq` DSP.
- `crates/bitchord-innertube` — YouTube Music InnerTube client (`VISIONOS`, `ANDROID_VR`, `IOS`, `WEB_REMIX`), `SAPISIDHASH` auth signing, and BotGuard HTTP bridge.
- `src-tauri` — Tauri v2 desktop shell, Windows Mica (`window-vibrancy`), hidden WebView2 BotGuard `PoToken` minter, and in-app YouTube sign-in capture.
- `src` — SolidJS + TypeScript frontend (*Visual Astra* PoC).

## Development (Windows)
```bash
npm install
npm run tauri dev
```

## Release Build
```bash
npm run tauri build
```
