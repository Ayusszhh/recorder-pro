<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/exports/lockups/recorder-pro-lockup-horizontal-dark-1200.png"><img src="brand/exports/lockups/recorder-pro-lockup-horizontal-1200.png" width="440" alt="Recorder Pro"></picture></p>

**Version 1.1.1**

Field recorder and waveform editor for **Windows**, **Linux** and **Android**, built with Rust + Tauri 2.

> **Linux users:** see [LINUX_INSTALL.md](LINUX_INSTALL.md) for installation and troubleshooting.

## Features

- **Recording:** 7 formats (WAV, MP3, OGG Vorbis, WMA, FLAC, OPUS, M4A/AAC), 9 sample rates
  (8-48 kHz), mono / stereo / dual mono, bitrate or quality options, software gain, AGC / noise
  suppressor / echo canceler approximations, skip silence (threshold, before, after), preview mode,
  time limit, backing track, keep awake, pause/resume, split while recording, paused-recording
  overwrite and auto-convert after recording.
- **Microphone switcher:** System default plus every input the OS reports (Rescan, in-use badge,
  saved `pref_input_device`, persisted across restarts). Compact layouts use a bottom sheet; desktop
  uses a top-bar picker overlay.
  - Windows desktop: an **(i)** tips button explains how to turn off Windows audio enhancements.
  - Linux: the picker notes that a headset mic in a combo jack shares the capture device and
    switches automatically; keep **System default** selected.
- **Playback:** accurate seek, selection playback, loop/invert selection, 0-100 % volume, live
  tempo / pitch / playing-rate / speech stretching (Rubber Band; Android uses the
  asetrate + aresample + atempo chain).
- **Editing:** convert, crop, cut, merge, concatenate, stretch export, rename, delete, copy / cut /
  paste, metadata tags and cover art, ringtone copy. Fade in/out, Normalize, Reverse, Insert silence
  and Cleanup (4 presets) write a new copy and keep the original.
- **Waveform:** canvas waveform, selection handles, markers, zoom 100-30000 %, pan and overview,
  live recording waveform.
- **UI:** 8 themes, 21 languages (RTL for Arabic and Persian), compact mode for phones and portrait
  tablets, keyboard shortcuts (Space, R, S, M, arrows, Home/End, Delete, Esc).
- **Sliders:** double-click (desktop) or double-tap (touch) resets any slider to its default;
  dragging never triggers a reset.
- **Brand:** the Wave Tile mark and the custom outlined wordmark; masters, exports, icons,
  guidelines and the brand board live in [`brand/`](brand/).

## Platform notes

| | Windows desktop | Linux desktop | Android |
| --- | --- | --- | --- |
| FFmpeg | bundled `ffmpeg.exe` | system `ffmpeg` | bundled `libffmpeg.so` (arm64-v8a, x86_64) |
| Time-stretch | Rubber Band | Rubber Band (system ffmpeg) | asetrate + aresample + atempo |
| Microphone picker | top-bar overlay | top-bar overlay + headset note | bottom sheet |
| Shared storage | normal folders | normal folders | **Main storage** folder (SAF) + library folders |
| Requirements | Windows 10/11, WebView2 | x86_64, WebKitGTK 4.1 | Android 8.0+ (SDK 26) |

On Android the library keeps its working copy in the app's `Private` folder; enable **Save new
recordings to main storage** to copy finished recordings to a shared folder. "Open with..." is in the
file menu and Edit tools. Android builds are signed with the Android debug keystore for sideloading.

## Downloads (v1.1.1)

Windows and Android files are in `dist/` and attached to the
[v1.1.1 release](https://github.com/Ayusszhh/recorder-pro/releases/tag/v1.1.1).

| Platform | File | Size | SHA-256 |
| --- | --- | --- | --- |
| Windows installer (NSIS, x64) | `RecorderPro-1.1.1-x64-setup.exe` | 45.06 MiB | `27E511EB5234D779E310D7EECFE23EF4DC322542E2D0CB41F3AABE51A13C1230` |
| Android APK, arm64 | `RecorderPro-1.1.1-arm64.apk` | 25.44 MiB | `ABFA0099367808451AF6B92E090AAF39D70AA1BBEC4FC4374E4E4209599DA100` |
| Android APK, x86_64 | `RecorderPro-1.1.1-x86_64.apk` | 26.44 MiB | `E15975903E9890CD25064EE5EE7CC9A6564F1387A681271D2FE8CABE0682A9CE` |

Windows: run the installer. Android: package `studio.recpro.desktop`, versionName `1.1.1`,
versionCode `1001001`; arm64 for phones/tablets, x86_64 for emulators.

Linux 1.1.1 packages (AppImage, RPM, DEB) are built from this source with `scripts/build-linux.sh`
on x86_64 Linux. The Linux 1.1.0 packages remain attached to the
[v1.1.0 release](https://github.com/Ayusszhh/recorder-pro/releases/tag/v1.1.0) and use the previous
icon.

The Windows build input `src-tauri/resources/bin/ffmpeg.exe` (193 MB) is stored compressed as
`src-tauri/resources/bin/ffmpeg.exe.zip` (69.12 MiB) because of GitHub's file size limit; expand it
before a Windows build.

## Build from source

Requirements: Rust (stable), Node.js 20+, `npm install` (installs the Tauri CLI).

**Windows (x64)**

```powershell
Expand-Archive -Path src-tauri\resources\bin\ffmpeg.exe.zip -DestinationPath src-tauri\resources\bin -Force
npm run build            # recpro.exe + NSIS installer in src-tauri/target/release/bundle/nsis
cargo test --manifest-path src-tauri\Cargo.toml
```

**Linux (x86_64)**

Install `ffmpeg`, `pkg-config`, a C compiler and the Tauri libraries (`libwebkit2gtk-4.1-dev`,
`libgtk-3-dev`, `libsoup-3.0-dev`, `libjavascriptcoregtk-4.1-dev` on Debian/Ubuntu; see
[LINUX_INSTALL.md](LINUX_INSTALL.md)):

```sh
./scripts/build-linux.sh   # AppImage, RPM and DEB copied to dist/
./scripts/install-linux.sh # per-user install from the AppImage (no root, no FUSE)
```

**Android** (JDK 21, Android SDK platform 37, NDK 27.0.12077973, Rust Android targets)

```powershell
$env:JAVA_HOME = "<jdk-21>"; $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"; $env:NDK_HOME = "$env:ANDROID_HOME\ndk\27.0.12077973"
$env:Path = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;" + $env:Path
npx tauri android build --debug --apk --target aarch64 --ci            # debug APK (WebView devtools)
npx tauri android build --apk --split-per-abi --target aarch64 x86_64 --ci   # release APKs
```

## Project layout

```
ui/                    HTML/CSS/JS UI (no bundler): core, deck, wave, library, dialogs, settings,
                       panels, mobile, metadata, app, i18n (21 languages), icons
src-tauri/src/         Rust engine: commands, audio, ops, ffmpeg, edit_cmds, settings, android JNI
src-tauri/gen/android/ Gradle/Kotlin project (MainActivity, prebuilt jniLibs)
src-tauri/resources/   ffmpeg.exe.zip (Windows build input)
scripts/               build-linux.sh, install-linux.sh
brand/                 Wave Tile logo kit: masters, exports, web/app icons, guidelines, brand board
dist/                  release installers (Windows, Android; Linux via scripts/build-linux.sh)
LINUX_INSTALL.md       Linux installation guide
```

## Verification

- `cargo test`: 9/9 pass.
- Windows release build (WebView2 over CDP): feature suite 71/71 (all 15 sliders, desktop microphone
  picker, Windows tips dialog, layout, About) plus brand checks (Wave Tile in the sidebar and About,
  new exe/installer icon); regression suites `t18` 50/50, `t19` 14/14, `t17` 13/13, `t16` 14/14,
  `t12` clean.
- Android (Lenovo TB361ZU tablet, Android 16, arm64, previous round on the same UI code): debug
  build 50/50 (touch double-tap reset on all 15 sliders, mic sheet, no console errors); arm64
  release APK 14/14 (in-place update, gain slider double-tap reset, settings, no crash/ANR). The
  1.1.1 APKs were verified statically (package `studio.recpro.desktop` 1.1.1 / 1001001, adaptive
  icon background `#FF5B45` + bars foreground, legacy and round launcher PNGs contain the Wave
  Tile); the tablet was disconnected during the 1.1.1 build.
- Linux 1.1.1 packages: build from this source with `scripts/build-linux.sh`; audio
  capture/playback was not exercised on Linux hardware.

## Known limitations

- No Speex format: the bundled FFmpeg builds cannot encode it.
- Android: no file import, custom library folders or cover picker; library files stay in app-private
  storage unless copied to Main storage.
- AGC, noise suppressor and echo canceler are approximations; desktop volume is software gain, not
  the system mixer.
- Linux builds are x86_64 only and need system FFmpeg with ALSA.
