---
name: windows-exe-build
description: Build the Windows installer (.exe / .msi) of Melo Moment from the Tauri desktop app in apps/desktop. Use when asked for a Windows build, an .exe, an .msi or a desktop installer.
---

# Windows .exe / .msi build

> **Status: not usable yet.** The Windows app (`apps/desktop`, Tauri + React) is planned in ARCHITECTURE.md (build order step 9) but doesn't exist. If `apps/desktop` is missing, say so and stop. Don't build a placeholder app.

## Prerequisites (Windows 10/11)
- Node ≥ 22.13 and the repo installed (`npm install` at the root)
- **Rust** stable: https://rustup.rs (`rustc --version`)
- **Microsoft C++ Build Tools** with "Desktop development with C++"
- **WebView2** (built into Windows 11)

## Build (once apps/desktop exists)
From the repo root, in a normal terminal:
```powershell
npm run build:windows
```
That script should be added together with the desktop app, as `npm run tauri build --workspace @melo/desktop`, copying the results to `dist/` the way `scripts/build-android.mjs` does. Tauri writes:
- `apps/desktop/src-tauri/target/release/bundle/nsis/Melo Moment_<version>_x64-setup.exe`: the installer most people want
- `apps/desktop/src-tauri/target/release/bundle/msi/Melo Moment_<version>_x64_en-US.msi`: for managed installs

The first build compiles Rust dependencies and takes a while; later builds are quick.

## Things the desktop app must get right before shipping
- **Icons:** `npx tauri icon packages/design/brand/app-icon.png` in `apps/desktop`.
- **"Open with Melo Moment"** for `.jpg`/`.jpeg`: `bundle.fileAssociations` in `tauri.conf.json` (ARCHITECTURE.md §9). The installer must not make Melo Moment the default photo viewer.
- **FFmpeg for MP4 export:** ship an LGPL build as a Tauri sidecar, not compiled in (risk R6).
- **Version:** keep `apps/desktop/src-tauri/tauri.conf.json` `version` in step with `apps/mobile/app.json`.

## Signing
Unsigned installers trigger Windows SmartScreen ("Windows protected your PC"). For wider distribution, sign with a code-signing certificate (Tauri's `bundle.windows.certificateThumbprint`, or Azure Trusted Signing). Buying and holding the certificate is the user's decision and account; never handle its password yourself.
