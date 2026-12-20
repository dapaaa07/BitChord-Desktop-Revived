# FungChord Desktop (Rust Rewrite of BitChord)

**FungChord** is a native Windows music streaming & Hi-Fi desktop client rewritten from scratch in **Rust + Tauri v2 + SolidJS**, based on and inspired by **[BitChord Desktop Revived](https://github.com/Bntagaaa/BitChord-Desktop-Revived)**.

## Goals & Highlights
- **2x–4x lighter & faster** than the original JVM / Compose Desktop build (no JVM runtime, fine-grained SolidJS reactivity, GPU-composited Liquid Glass surfaces).
- **Compact Windows installer (`< 100 MB`)** using WebView2 + native Rust audio/network crates.
- **Native Rust Audio Engine**: `symphonia` decoder + `cpal` WASAPI Shared & `wasapi` Exclusive mode + 10-band SVF Parametric EQ + `-14 LUFS` loudness normalization + Spatial Audio + Bit-Perfect bypass.
- **Full YouTube Music & YouTube Video Integration**: Home/New/Moods & Genres discovery, debounced search autocomplete & history, Artist pages, synced LrcLib lyrics, Up Next radio, and signed-in Google account personalization.

## Architecture
- `crates/bitchord-core` — Core models and lightweight `axum` local `StreamProxy` (range-aware HTTP proxy for WebView2 `<audio>`/`<video>` streaming).
- `crates/bitchord-audio` — Pure-Rust `symphonia` audio probe/decoder, `cpal` / WASAPI Shared & Exclusive audio engine, and SVF `ParametricEq` DSP.
- `crates/bitchord-innertube` — YouTube Music & YouTube InnerTube client (`VISIONOS`, `WEB_REMIX`, `ANDROID_VR`, `IOS`), `rquickjs` `yt-dlp/ejs` cipher solver, `SAPISIDHASH` auth signing, LrcLib synced lyrics, and BotGuard bridge.
- `src-tauri` — Tauri v2 desktop shell, Windows DWM Mica (`window-vibrancy`), hidden WebView2 BotGuard `PoToken` minter, and in-app YouTube sign-in capture.
- `src` — SolidJS + TypeScript *Visual Astra* Liquid Glass frontend.

## Development (Windows)
```bash
npm install
npm run tauri dev
```

## Release Build
```bash
npm run tauri build
```
