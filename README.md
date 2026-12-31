<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/exports/lockups/recorder-pro-lockup-horizontal-dark-1200.png"><img src="brand/exports/lockups/recorder-pro-lockup-horizontal-1200.png" width="440" alt="Recorder Pro"></picture></p>

**Version 1.1.2**

Field recorder and waveform editor for **Windows**, **Linux** and **Android**.

> **Linux users:** see [LINUX_INSTALL.md](LINUX_INSTALL.md) for installation and troubleshooting.

## Screenshots

Desktop (2880×1800) and Android (1600×2560) in the dark **Console** theme and the light **Studio**
theme — a selected waveform region and playback part-way through a take.

| | Selected region | Playing |
| --- | --- | --- |
| **Desktop · Console (dark)** | ![Desktop console — selected region](screenshots/desktop-console-selection.png) | ![Desktop console — playing](screenshots/desktop-console-playing.png) |
| **Desktop · Studio (light)** | ![Desktop studio — selected region](screenshots/desktop-studio-selection.png) | ![Desktop studio — playing](screenshots/desktop-studio-playing.png) |
| **Android · Console (dark)** | ![Android console — selected region](screenshots/android-console-selection.png) | ![Android console — playing](screenshots/android-console-playing.png) |
| **Android · Studio (light)** | ![Android studio — selected region](screenshots/android-studio-selection.png) | ![Android studio — playing](screenshots/android-studio-playing.png) |

<p>
<img src="screenshots/desktop-theme-settings.png" width="49%" alt="Desktop settings — themes">
<img src="screenshots/android-options.png" width="24%" alt="Android options sheet">
<img src="screenshots/android-library.png" width="24%" alt="Android library sheet">
</p>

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
- **Android direct storage:** choose a shared folder as **Main storage** (Settings › Storage) and
  grant *All files access*; the folder joins the library and becomes the recording folder, so new
  recordings, edits and renames are written straight into it - no library copy, no copy step.
  Without the permission (or for non-local providers) finished recordings are copied to the chosen
  folder after saving.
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
| Shared storage | normal folders | normal folders | **Main storage** shared folder (direct) + library folders |
| Requirements | Windows 10/11, WebView2 | x86_64, WebKitGTK 4.1 | Android 8.0+ (SDK 26); direct shared-folder storage needs Android 11+ with "All files access" |

On Android the built-in library folders (`Private`, `App storage`, `Music`, `Recordings`) live in
app-private storage. To record straight into shared storage, open **Settings › Storage › Main
storage**, pick a folder and grant **All files access** (Android 11+, via *Open settings*): the
folder is added to the library as **Main storage** and selected as the recording location, so
recordings, edits, renames and deletes happen in place with no extra copies. The **Record directly in
this folder** switch turns this on or off; without the permission, finished recordings are copied to
the chosen folder after saving. "Open with..." is in the file menu and Edit tools. Android builds are
signed with the Android debug keystore for sideloading.

## Downloads (v1.1.2)

All files are in `dist/` and attached to the
[v1.1.2 release](https://github.com/Ayusszhh/recorder-pro/releases/tag/v1.1.2).

| Platform | File | Size | SHA-256 |
| --- | --- | --- | --- |
| Windows installer (NSIS, x64) | `RecorderPro-1.1.2-x64-setup.exe` | 45.06 MiB | `B03889659CFC3AAC57D8630577C5376C2337F4B3EBAEFACC2B6C5FFB9C6F3691` |
| Android APK, arm64 | `RecorderPro-1.1.2-arm64.apk` | 25.45 MiB | `ACFCBCFC0C03597BB1709A49EE931758E444BAE3E94C67997AB6F1020158A3D5` |
| Android APK, x86_64 | `RecorderPro-1.1.2-x86_64.apk` | 26.45 MiB | `B5E5A37ED684AA80FC8FCD0A0FC79082AD6EB70F0D168B1CD73FCA4A470ADC47` |
| Linux AppImage, x86_64 | `RecorderPro-1.1.2-x86_64.AppImage` | 97.81 MiB | `9FA6B76B7D520A4479D4963FCAE8B89DE5223BF1301A7292A294BBB3B8549313` |
| Linux RPM, x86_64 | `RecorderPro-1.1.2-x86_64.rpm` | 2.46 MiB | `1A5DD37D8F11FA080AA2E891C6028D542CFB8BFB574AE0765B4F561167408F19` |
| Linux DEB, amd64 | `RecorderPro-1.1.2-amd64.deb` | 2.46 MiB | `D522F46ABFB981CAD95169E3A004B25DAFF83999BF0587E351E953010D67D407` |

Windows: run the installer. Android: package `studio.recpro.desktop`, versionName `1.1.2`,
versionCode `1001002`; arm64 for phones/tablets, x86_64 for emulators.

Linux packages are x86_64 and use the system `ffmpeg` (the RPM requires `/usr/bin/ffmpeg`); see
[LINUX_INSTALL.md](LINUX_INSTALL.md).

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
- Android (Lenovo TB361ZU tablet, Android 16, arm64, debug build over WebView devtools): direct
  main storage verified end to end - SAF folder picked as `Internal storage/Documents/RecProDirect`,
  All files access granted, folder added to the library as "Main storage" and made the recording
  folder; recordings landed only in the shared folder (app-private `Music` untouched), played back
  and edited (Fade in) and renamed in place; toggle off saved to `Music` with no copy, toggle on
  returned to Main storage; the "Allow file access" row and note appear when access is missing
  (main folder removed, current folder falls back to `Music`) and the folder is restored when access
  returns and the app regains focus; "Save to main storage" copies directly and never duplicates;
  the *Open settings* button opens the system All files access screen; "Stop using" clears the
  folder and switches back to `Music`.
- Android release APK 1.1.2 (arm64, installed in place over 1.1.1 on the tablet): release smoke
  14/14 (package `studio.recpro.desktop` 1.1.2 / 1001002, compact home, mic sheet, gain slider
  double-tap reset, Storage settings opens, no crash/ANR); both APKs checked statically
  (adaptive/legacy/round Wave Tile icons, `MANAGE_EXTERNAL_STORAGE` declared). Earlier rounds on the
  same UI code: touch double-tap reset suite 50/50 (debug) and release smoke 14/14.
- Linux 1.1.2 packages (AppImage, RPM, DEB) built with `scripts/build-linux.sh` on x86_64 Linux;
  package metadata is 1.1.2 x86_64 (RPM depends on `/usr/bin/ffmpeg`). Audio capture/playback was
  not exercised on Linux hardware.

## Known limitations

- No Speex format: the bundled FFmpeg builds cannot encode it.
- Android: no file import, custom library folders or cover picker; library files stay in app-private
  storage unless copied to Main storage.
- AGC, noise suppressor and echo canceler are approximations; desktop volume is software gain, not
  the system mixer.
- Linux builds are x86_64 only and need system FFmpeg with ALSA.

## License

Recorder Pro is free software licensed under the **GNU General Public License v3.0**
(`GPL-3.0-only`). See [`LICENSE`](LICENSE).

You may use, study, share and modify it. If you distribute modified versions, you must keep them
under the same license and make the source available. There is no warranty.

Third-party components keep their own licenses: FFmpeg (bundled on Windows/Android, system package
on Linux) is a separate GPL program; Tauri and its crates/dependencies are MIT/Apache-2.0.
