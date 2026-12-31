# Recorder Pro

**Version 1.1.0**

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

## Downloads (v1.1.0)

All files are in `dist/` and attached to the
[v1.1.0 release](https://github.com/Ayusszhh/recorder-pro/releases/tag/v1.1.0).

| Platform | File | Size | SHA-256 |
| --- | --- | --- | --- |
| Windows installer (NSIS, x64) | `RecorderPro-1.1.0-x64-setup.exe` | 45.11 MiB | `46B9E7669BA0A4158006B8639944241FB9552BC479B1E17F5759BCCDBBBB74ED` |
| Android APK, arm64 | `RecorderPro-1.1.0-arm64.apk` | 25.46 MiB | `315F64917DC0277AA50FB766C87C7239102BB93355C5CBDFCEFB252852DCEC6C` |
| Android APK, x86_64 | `RecorderPro-1.1.0-x86_64.apk` | 26.45 MiB | `663A4EFB960B08028E1E20D54FEDAF1B66305771817E7945B698F9F0346D97A4` |
| Linux AppImage, x86_64 | `RecorderPro-1.1.0-x86_64.AppImage` | 97.87 MiB | `48A1A53D196E929DDD4BBDD36CE7B47082D25FCA9F01EBB2CE40D73234AE8457` |
| Linux RPM, x86_64 | `RecorderPro-1.1.0-x86_64.rpm` | 2.52 MiB | `9CF4DC8A136188F2ABD4B8AA07A33EDA56173B1163C4A745541CFFC7BC60F802` |
| Linux DEB, amd64 | `RecorderPro-1.1.0-amd64.deb` | 2.51 MiB | `99C63734F7860073EFCB88C7825590A8EF026E0C2BF21E67672FF4B10137C1BD` |

Windows: run the installer. Android: package `studio.recpro.desktop`, versionName `1.1.0`,
versionCode `1001000`; arm64 for phones/tablets, x86_64 for emulators.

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
dist/                  release installers (Windows, Android, Linux)
LINUX_INSTALL.md       Linux installation guide
```

## Verification

- `cargo test`: 9/9 pass.
- Windows release build (WebView2 over CDP): 1.1.0 feature suite 71/71 (all 15 sliders, desktop
  microphone picker, Windows tips dialog, layout, About); regression suites `t18` 50/50, `t19` 14/14,
  `t17` 13/13, `t16` 14/14, `t12` clean.
- Android tablet (Lenovo TB361ZU, Android 16, arm64): debug build 50/50 (touch double-tap reset on
  all 15 sliders, mic sheet, no console errors); arm64 release APK 14/14 (in-place update, mic
  sheet, gain slider double-tap reset, settings, no crash/ANR).
- Linux 1.1.0 packages (AppImage, RPM, DEB) were built from this source with `scripts/build-linux.sh`;
  package metadata is 1.1.0 x86_64. Audio capture/playback was not exercised on Linux hardware.

## Known limitations

- No Speex format: the bundled FFmpeg builds cannot encode it.
- Android: no file import, custom library folders or cover picker; library files stay in app-private
  storage unless copied to Main storage.
- AGC, noise suppressor and echo canceler are approximations; desktop volume is software gain, not
  the system mixer.
- Linux builds are x86_64 only and need system FFmpeg with ALSA.
