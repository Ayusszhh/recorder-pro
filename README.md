# Recorder Pro

**Version 1.0.0 — First version**

Fast, fully offline field recorder and waveform editor for **Windows desktop**, **Linux desktop** and
**Android**, built with **Rust + Tauri 2**. No ads, no trackers, no analytics, no billing and no
network requests.

> **Linux desktop users:** see **[LINUX_INSTALL.md](LINUX_INSTALL.md)** for the step-by-step Linux
> installation guide (per-user installer, AppImage, DEB, RPM) and troubleshooting.

---

## What is inside

| Layer | Technology |
| --- | --- |
| Core engine | Rust (edition 2021) — `recpro_lib` |
| Audio I/O | cpal 0.16 — WASAPI on Windows, ALSA on Linux, AAudio on Android |
| Codecs / filters / tags | FFmpeg executable (GPL) driven by the Rust engine — bundled on Windows/Android, system `ffmpeg` on Linux |
| Shell | Tauri 2 (WebView2 on Windows, WebKitGTK on Linux, Android WebView on Android) |
| UI | Dependency-free HTML / CSS / JavaScript (no bundler) |
| Languages | 21 interface languages, including RTL layout for Arabic and Persian |

### Recording

* **Sample rates:** 8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000 Hz.
  The microphone is captured at the device's native mix rate and resampled during encoding.
* **Formats (7):**

  | Format | Codec | Lossless | Options |
  | --- | --- | --- | --- |
  | WAV | PCM 16-bit | yes | — (direct file when rate/channels match the device) |
  | MP3 | LAME (`libmp3lame`) | no | bitrate 24–320 kbps |
  | OGG Vorbis | `libvorbis` | no | quality 1–10 |
  | WMA | WMA v2 (`wmav2`) | no | bitrate 24–320 kbps |
  | FLAC | `flac` | yes | — |
  | OPUS | `libopus` | no | bitrate 24–320 kbps (mono capped at 256 kbps) |
  | M4A (AAC) | native `aac` (AAC-LC) | no | bitrate 24–320 kbps |

* **Channels:** Mono, Stereo, Mono ×2 (dual mono; encoded as two identical channels).
* **Format edge cases handled explicitly:**
  * Opus only supports 8 / 12 / 16 / 24 / 48 kHz. Other requested rates are mapped to the nearest
    supported rate (8, 11.025, 12 kHz → 12 kHz where needed; 22.05 kHz → 24 kHz; 32 / 44.1 / 48 kHz
    → 48 kHz). `.opus` files always report 48000 Hz on decode, as required by Opus.
  * Opus mono is clamped to 256 kbps, the codec's per-channel maximum; stereo accepts 320 kbps.
  * MP3 at 8 / 11.025 / 12 kHz uses valid MPEG-2.5 bitrates (LAME encodes e.g. a 128 kbps request as
    64 kbps at those rates).
  * OGG Vorbis tags are written during the initial encode, never by stream-copy remuxing. Very short
    Vorbis files whose remux would wrap the Ogg granule position are automatically re-encoded when
    editing metadata; the duration stays correct.
* **Capture processing:** software gain (-20…+20 dB), AGC approximation, noise suppressor
  approximation (80 Hz high-pass + STFT gate), echo canceler approximation (NLMS), skip silence
  (threshold, pre-roll, post-roll), preview mode (temp WAV, discarded on stop), time limit,
  backing track playback, keep-awake lock.
* **Transport:** pause/resume, split while recording, paused-recording overwrite (pause, tap or drag
  the live waveform to trim from that point, then resume — the old tail is overwritten), time-limit
  auto-stop, auto-convert after recording (optional delete of original after verification).
* **Microphone switcher:** the compact top-bar microphone button opens a bottom sheet listing the
  system default plus every input the OS reports (Rescan refreshes the list). The choice is saved as
  `pref_input_device`; the active input carries the row check and the button shows a small dot when a
  custom input is selected. A recording in progress keeps the input it started with — the sheet's
  "In use now" badge and note say that a new choice applies to the next take — and every new take
  starts on the saved input. If that device disappears, the engine falls back to the system default and
  the status text follows the real input again after stop.
* **Android main storage (shared folder):** Settings › Storage (also reachable from the Files folder
  menu) → **Choose folder…** opens the system folder picker (Storage Access Framework). The chosen
  folder is kept with a persisted read/write grant. With **Save new recordings to main storage** on
  (the default), every finished recording — after auto-convert when enabled — is copied into that
  folder as a plain file any player or file manager can open. **Change folder…** releases the old
  grant and picks a new folder, **Stop using** clears the setting and its grant, **Copy all
  recordings to main storage** copies the library folder (already-copied files are skipped, not
  duplicated), and each file menu has **Save to main storage**. The app library keeps its private
  working copy for playback and editing.
* **Open with… (Android):** the file context menu and the last Edit tool tile (where desktop builds
  show "Show in folder") open the recording in another installed app (music player, file manager…)
  through the app's FileProvider, an `ACTION_VIEW` intent with a read grant and the system chooser.
  In-app playback is paused first.
* **Tags:** default artist/album/comment and optional cover art, written with FFmpeg each time a
  recording is saved.
* **Recovery:** interrupted takes left in the cache are recovered on start-up and reported.

### Playback and time-stretching

* Files are decoded by FFmpeg to f32 stereo at 44.1 kHz and played through cpal with accurate seek,
  selection playback, loop-on-selection, invert-selection, 0–100 % volume and live time-stretching.
* Tempo, pitch, playing rate and speech mode use SoundTouch-style ratios:
  `tempoRatio = (1 + tempo/100) * (1 + rate/100)`, `pitchRatio = 2^(pitch/12) * (1 + rate/100)`,
  duration factor `1 / tempoRatio`.
  * Windows: FFmpeg Rubber Band filter (`rubberband=tempo=…:pitch=…[:formant=preserved]`).
  * Android: the bundled FFmpeg has no Rubber Band, so the engine uses `asetrate` + `aresample` +
    chained `atempo` stages with the same ratios.

### Editing and conversion

* Every operation writes a work file, validates it, then moves it to a unique final name; the source
  is only removed after the result has been verified.
* Supported operations: convert (7 formats, 9 rates, 3 channel modes, bitrate/quality options),
  crop selection, cut selection, merge (mix, auto-limited), concatenate (ordered join), time-stretch
  export, rename, delete, copy/cut/paste clipboard, metadata tags + cover art, ringtone copy
  (MP3 44.1 kHz mono 192 kbps into `<current folder>/Ringtones`), and six whole-file / insert tools:
  * **Fade in / Fade out** — FFmpeg `afade`; the length is entered in seconds or left empty for
    automatic length (1.5 s or a quarter of the file, whichever is shorter), clamped to 20 ms–file
    length.
  * **Normalize** — measures the peak (`volumedetect`) and lifts it to −1 dBFS, capped at ±40 dB;
    silent files (peak ≤ −90 dB) are rejected with a clear message.
  * **Reverse** — `areverse`; markers are mirrored (`time = duration − time`) and re-sorted.
  * **Insert silence** — inserts 10 ms–1 h of silence (`anullsrc`, resampled to the file's rate and
    channel layout) at the current cursor position; markers at or after the cursor shift by the
    inserted length.
  * **Cleanup** — four presets built from high-pass + FFT denoise (`afftdn`): Light, Default, Strong
    and Voice (adds a 3 kHz presence EQ and gentle compression, with no makeup gain so the noise floor
    stays down).
  * These tools write an explicit copy (`<name>_fadein`, `_fadeout`, `_normalize`, `_reverse`,
    `_silence`, `_cleanup`) and never delete the original; selection crop/cut still honor the
    delete-original preference.
  * Edits of the open file keep its sample rate and mono/stereo layout when the deck knows them, so a
    48 kHz stereo take edited from the editor never silently becomes 44.1 kHz mono.
* Markers stay attached to edits (shifted, cropped, cut, cut removed on reverse, shifted on inserted
  silence, renamed with the file).
* Waveform peaks and duration probing use FFmpeg only (no ffprobe required).

### UI

* Field-recorder console: library sidebar + waveform deck + transport + dock panels
  (Record / Play / Edit / Convert).
* Canvas waveform with played/unplayed coloring, time grid, selection handles and drag-move,
  loop/invert overlay, markers (double-click to add, drag, label, nudge, delete), hover time, zoom
  (wheel / Ctrl-wheel, 100 %–30000 %), pan (Shift-wheel or drag in overview) and overview mini-map.
* **High-refresh rendering:** the animation loop and live waveform run on every
  `requestAnimationFrame` (no 33 ms throttle). The live view uses a fixed 9–18 s window that scrolls
  once full and receives incremental peaks from the engine every ~20 ms (`get_live_frame` with a
  generation counter). File waveforms, selection layers and the overview are cached offscreen and
  composited per frame.
* **Flat, expressive controls:** solid tonal squircle transport button, flat theme-aware buttons
  with state-layer hovers (no gradients), spring press feedback and compositor-only motion.
* **8 themes:** Console (dark), Studio (light), Midnight, Ember, Forest, Orchid, Paper (light), Ice
  (light), chosen from a visual grid in Settings → Interface (`pref_theme` 1–8). All palettes define
  explicit waveform-button contrast (`--wave-ink`).
* **Compact mode** for phones and portrait tablets (and short landscape phones), toggled by
  `ui/mobile.js` using `(max-width: 900px) and (orientation: portrait), (max-width: 1000px) and
  (max-height: 520px)`:
  * Slim top bar with title, format/rate summary, and 40 px squircles on the top-right: the
    **microphone switcher** (dot marks a custom input) and Settings. The waveform deck fills the screen.
  * One compact transport (primary record/play, time, play/pause, stop) and a bottom bar
    (New · Files · Edit · Options). Files opens the library sheet with its file-count badge; Options
    opens Record/Play/Edit/Convert panels as bottom sheets.
  * **Microphone sheet:** system default plus named inputs, selected check, "In use now" badge on the
    live input, Rescan, and Done; while recording it notes that a new choice applies to the next take.
  * **Permanent edit mode (Edit):** the waveform shrinks to 140–180 px (160–230 px on ≥640 px
    tablets) and the full editing panel — selection readout, nudge row and 18 tool tiles including
    Fade in, Fade out, Normalize, Reverse, Cleanup and Insert silence — stays on screen below it, in a
    3-column grid on phones (4 columns on ≥640 px); on Android the desktop-only Show in folder tile
    becomes **Open with…**. Done restores the normal compact view.
  * Toasts center below the top bar and clamp to the viewport width.
* **Android system bars:** Android 15+ draws apps edge-to-edge. `MainActivity` forwards real
  status-bar, navigation-bar and cutout insets to the page as `--safe-top/right/bottom/left` CSS
  variables (falling back to `env(safe-area-inset-*)` elsewhere), so headers, toasts, sheets and
  bottom buttons never sit under the clock, battery icons or gesture pill.
* Keyboard shortcuts: `Space` play/pause (or pause/resume recording; starts recording when idle),
  `R` start/stop recording, `S` split while recording, `M` marker at playhead, `←/→` seek ∓/±1 s
  (`Shift` 5 s), `Home/End`, `Delete` selected files, `Esc` close dialog / stop.

---

## Platform differences (Windows desktop vs Android)

| Area | Windows desktop | Android |
| --- | --- | --- |
| Application id | `studio.recpro.desktop` | `studio.recpro.desktop` |
| App data | `%APPDATA%\studio.recpro.desktop` | `/data/user/0/studio.recpro.desktop` |
| Recording folders | Phone (private) `%APPDATA%\studio.recpro.desktop\Recordings`, `Documents\Recorder Pro`, `Music\Recorder Pro`, `Recordings\Recorder Pro`; custom folders via folder picker | Built-in library folders inside app data: `Private`, `External`, `Music`, `Recordings` (no storage permission needed), plus **Main storage**: a shared folder chosen with the system folder picker (SAF) |
| Main storage (shared folder) | any normal folder (custom folders already work) | System folder picker (`ACTION_OPEN_DOCUMENT_TREE`), persisted read/write permission; finished recordings are copied there automatically when enabled; single-file and copy-all export for existing recordings |
| FFmpeg | `resources/bin/ffmpeg.exe` (GPL build with Rubber Band) | `libffmpeg.so` for arm64-v8a / x86_64 in `jniLibs` (prebuilt FFmpeg 9.1 from [Tyrrrz/FFmpegBin](https://github.com/Tyrrrz/FFmpegBin)) + `libc++_shared.so` from the NDK; executed from `nativeLibraryDir` |
| Time-stretch | Rubber Band filter | `asetrate` + `aresample` + `atempo` chain |
| Keep awake | `SetThreadExecutionState` | `PARTIAL_WAKE_LOCK` (`WAKE_LOCK` permission) while recording |
| CPU meter | `GetSystemTimes` | shows 0 % (not available) |
| Clipboard "Copy path" | Win32 clipboard | `ClipboardManager` via JNI |
| "Open with…" | — (in-app playback only) | `FileProvider` content URI + `ACTION_VIEW` system chooser, so any installed player or file manager can open the recording |
| "Show in folder" | Explorer `/select` | not available; the same Edit tool tile becomes "Open with…" |
| Import / custom folders / cover picker / backing-track picker | OS dialogs (`rfd`) | not available (hidden or clear message); backing track can be set from the selected library file, covers can be removed/kept, and files placed into the app folders are listed automatically |
| Microphone permission | OS privacy setting | `MainActivity` shows the system `RECORD_AUDIO` dialog on first launch; pressing record without the grant shows a message and re-requests it |
| Volume | 0–100 % software gain in the playback engine | same |
| Network permission | none used | `INTERNET` is declared by the Tauri Android template because the WebView loads the bundled UI from `http://tauri.localhost`; the app makes no network requests |

`RECORD_AUDIO` and `WAKE_LOCK` are declared in
`src-tauri/gen/android/app/src/main/AndroidManifest.xml`. `minSdk` is 26 (AAudio requirement),
`targetSdk` is 37. `packaging.jniLibs.useLegacyPackaging = true` extracts native libraries so
`libffmpeg.so` can be executed.

Android implementation notes:

* `ndk_context::android_context()` exposes the **Application** context, not the Activity.
  `MainActivity` therefore shows the permission dialog on the UI thread itself and registers with
  the Rust engine through the JNI callbacks `nativeAttachActivity()` / `nativeDetachActivity()`
  (`android.rs` stores a JNI global reference). Rust `request_record_permission()` calls
  `MainActivity.requestRecordPermission()` through that reference; `has_record_permission()` uses
  `checkSelfPermission` on the Application. Every JNI helper runs in a local-reference frame and
  clears/logs pending exceptions so denials or missing methods can never crash the process.
* `MainActivity.isEmulator()` switches the WebView to a software layer on emulators only, working
  around SwiftShader not compositing 2D canvas layers; real devices keep hardware acceleration.
* `MainActivity.applySystemBarInsets()` uses `ViewCompat.setOnApplyWindowInsetsListener` and forwards
  `systemBars() | displayCutout()` insets (converted to dp) into the WebView as CSS variables. It
  re-applies after page load and on resume.
* On slow devices the WebView can finish loading before Rust setup has finished scanning audio
  devices and managed the app state. `app.js` therefore retries `get_bootstrap` while the command
  reports "state not managed" (up to 30 s) instead of failing the boot screen.
* **Main storage:** `MainActivity.pickMainStorageFolder()` launches `ACTION_OPEN_DOCUMENT_TREE`;
  `onActivityResult` takes a persistable read/write grant and reports the folder through
  `nativeOnMainStoragePicked(...)` to `android.rs`, which stores `pref_main_tree`, `pref_main_name`
  and `pref_main_path` (`get_main_storage` collects the asynchronous result; the page polls while the
  picker is open). `saveFileToTree()` creates a document with `DocumentsContract.createDocument`
  (same-name files become `name (1).ext`; an existing same-name, same-size file counts as already
  copied) and streams the bytes with `ContentResolver.openOutputStream`. `stop_recording` copies each
  finished take when auto-save is on; `export_to_main_storage` copies on demand; replacing or
  clearing the folder releases the old persisted grant.
* **Opening files in other apps:** `MainActivity.openFileWith()` builds a
  `content://studio.recpro.desktop.fileprovider/...` URI (FileProvider configured in the manifest and
  `res/xml/file_paths.xml`, including a `<root-path>` for the app data folder) and starts
  `Intent.createChooser(ACTION_VIEW, mime)` with `FLAG_GRANT_READ_URI_PERMISSION`.
* The settings modal attaches its click/change listeners to the shared `#modalBody`. They are now
  bound to an `AbortController` that is aborted when the modal closes; before this fix, reopening
  Settings several times in one session stacked listeners and made one click run multiple times
  (duplicate copy-all work and toasts).

---

## Project layout

```
recorder-pro/                     repository root (Tauri app; local working folder was recforge/)
  README.md, LINUX_INSTALL.md     overview, build/verification notes and Linux installation guide
  package.json                    Tauri CLI scripts (dev / build / android), version 1.0.0
  ui/
    index.html, styles.css        app shell, tokens, 8 themes, safe-area variables, compact mode
    icons.js                      SVG icon set + morphing transport icon
    i18n.js                       21 languages (Recorder Pro strings)
    core.js                       i18n, state, Tauri bridge, formatters, toasts, modals
    library.js                    folders, file list, selection, clipboard, context menu, file ops
    wave.js                       waveform/overview canvas, cached layers, overwrite scrub, markers
    dialogs.js                    rename, convert, order (merge/concat), stretch export, time limit, backing,
                                  seconds prompt, fade, insert-silence and cleanup-preset dialogs
    metadata.js                   tag/cover editor
    settings.js                   settings modal (6 tabs + theme grid + About)
    deck.js                       file loading, transport state machine, live-frame feed, overwrite, recording, playback
    mobile.js                     compact mode controller: bottom sheets, microphone switcher, permanent edit mode,
                                  mobile bar, top-bar mic dot/badges
    panels.js                     Record / Play / Edit / Convert dock bindings
    app.js                        boot, recovery dialog, shortcuts, error handling
  src-tauri/
    Cargo.toml                    package `recpro` → `recpro_lib` (staticlib/cdylib/rlib) + `recpro.exe`
    src/lib.rs                    shared entry point (desktop + mobile entry point)
    src/main.rs                   Windows entry point
    src/android.rs                JNI helpers (native lib dir, mic permission, clipboard, wake lock)
    src/commands.rs               AppState + Tauri commands (bootstrap, files, playback, recording,
                                  live frame, overwrite, markers, metadata…)
    src/edit_cmds.rs              convert/edit/ringtone/rename/delete/paste/import/share/reveal
    src/ops.rs, ffmpeg.rs         FFmpeg arguments, probing, tags, peaks, stretch filters, OGG handling
    src/audio.rs                  cpal recorder (gain/AGC/NS/AEC/skip-silence/overwrite) + playback + live peaks
    src/settings.rs               defaults, folders, name formats, stretch ratios
    tauri.conf.json               productName Recorder Pro, version 1.0.0, identifier studio.recpro.desktop
    tauri.android.conf.json       Android overrides (no desktop ffmpeg resource, minSdk 26)
    tauri.linux.conf.json         Linux overrides (deb/rpm/AppImage bundles, no Windows ffmpeg resource, ffmpeg dependency)
    gen/android/                  Gradle/Kotlin project
      app/build.gradle.kts        namespace/applicationId studio.recpro.desktop
      app/src/main/java/studio/recpro/desktop/MainActivity.kt
      app/src/main/jniLibs/       libffmpeg.so + libc++_shared.so per ABI (arm64-v8a, x86_64)
  scripts/build-linux.sh          build deb/rpm/AppImage from source and copy them to dist/
  scripts/install-linux.sh        universal per-user Linux installer / uninstaller (AppImage based)
  dist/                           RecorderPro-1.0.0 installers (Windows, Android, Linux)
```

Local verification scripts (`_analysis/` in the development workspace) and build caches are not part
of this repository.

---

## Build

### Linux desktop

Requirements (x86_64): Rust stable (`rustup`), Node.js 20+, a C compiler, `pkg-config`, `ffmpeg`, and
the Tauri Linux development libraries:

```sh
# Debian/Ubuntu
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev libjavascriptcoregtk-4.1-dev
# Fedora
sudo dnf install webkit2gtk4.1-devel gtk3-devel libsoup3-devel javascriptcoregtk4.1-devel
# Arch
sudo pacman -S webkit2gtk-4.1 gtk3 libsoup3
```

Build all Linux bundles and copy them to `dist/`:

```sh
./scripts/build-linux.sh     # run from the repository root; deb + rpm + AppImage in dist/
```

The first build downloads Cargo/npm packages and the Tauri linuxdeploy tools. The script reuses the
AppImage runtime from Tauri's cached linuxdeploy AppImage when present (avoiding appimagetool's
GitHub runtime download); on a completely fresh machine whose network blocks GitHub release assets,
extract a type-2 x86_64 runtime and set `LDAI_RUNTIME_FILE=/path/to/runtime-x86_64`.
`src-tauri/tauri.linux.conf.json` is merged automatically on Linux; Windows and Android builds are
unchanged.

End-user installation is also documented step by step in [LINUX_INSTALL.md](LINUX_INSTALL.md).

Install / run options:

* **Universal per-user installer (any Linux distro, no root):**
  ```sh
  ./scripts/install-linux.sh             # installs under ~/.local (override with PREFIX=...)
  ~/.local/bin/recorder-pro              # or launch "Recorder Pro" from the app menu
  ./scripts/install-linux.sh --uninstall # removes launcher, app files, desktop entry and icon
  ```
  It extracts the AppImage to `~/.local/lib/recorder-pro` (no FUSE needed) and keeps recordings and
  user data untouched on uninstall.
* **Standalone AppImage:**
  `chmod +x dist/RecorderPro-1.0.0-x86_64.AppImage && ./dist/RecorderPro-1.0.0-x86_64.AppImage`
  (use `--appimage-extract-and-run` if FUSE/libfuse2 is unavailable).
* **Fedora / openSUSE:** `sudo dnf install ./dist/RecorderPro-1.0.0-x86_64.rpm` (or `sudo zypper install ./dist/...`).
* **Debian / Ubuntu:** `sudo apt install ./dist/RecorderPro-1.0.0-amd64.deb`.

Linux uses the system `ffmpeg` from `PATH` (the deb/rpm packages declare the dependency; install it
for the AppImage/installer too). Audio uses ALSA via `cpal`. The Linux release builds, the AppImage
and the per-user install/uninstall flow were verified in the Linux build environment; audio
capture/playback was not exercised on Linux audio hardware there.

### Windows desktop

Requirements: Rust stable (MSVC toolchain), Node.js 20+, WebView2 runtime.

The Windows build input `src-tauri/resources/bin/ffmpeg.exe` (193 MB) is stored compressed in the
repository as `src-tauri/resources/bin/ffmpeg.exe.zip` (69 MB) to stay under GitHub's 100 MiB file
limit. Expand it once before building:

```powershell
Expand-Archive -Path src-tauri\resources\bin\ffmpeg.exe.zip -DestinationPath src-tauri\resources\bin -Force
```

Then build from the repository root:

```powershell
npm install
npm run build            # release recpro.exe + NSIS installer in src-tauri/target/release/bundle/nsis
npx tauri build --debug  # quick debug build (no installer)
```

The release executable is `src-tauri/target/release/recpro.exe`. It needs
`resources/bin/ffmpeg.exe` relative to its install folder (the NSIS installer places it
automatically). If the Tauri CLI cannot download the NSIS toolchain (proxy/timeouts), put
`nsis-3.13` and `nsis_tauri_utils` so that `makensis.exe` and
`Plugins/x86-unicode/nsis_tauri_utils.dll` exist, set `NSIS_PATH` to that folder, copy the plugins
folder to `%LOCALAPPDATA%\tauri\NSIS-plugins\nsis_tauri_utils-0.6.1\Plugins`, then run
`npx tauri build --bundles nsis`.

`src-tauri/resources/bin/ffmpeg.exe` is bundled next to the app (GPL build with libmp3lame,
libvorbis, libopus, Rubber Band and the native wma/flac/aac/PCM encoders). Unit tests:

```powershell
cargo test --manifest-path src-tauri\Cargo.toml
```

### Android

Tested with: JDK 21, Android SDK platform 37, NDK 27.0.12077973, Rust Android targets
(`rustup target add aarch64-linux-android x86_64-linux-android`), Gradle 9.9.2 (downloaded by the
wrapper on first run).

```powershell
$env:JAVA_HOME    = "<jdk-21>"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:NDK_HOME     = "$env:ANDROID_HOME\ndk\27.0.12077973"
$env:Path         = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;" + $env:Path

npm install
npx tauri android build --debug --apk --split-per-abi --target x86_64 --ci             # emulator debug
npx tauri android build --debug --apk --split-per-abi --target aarch64 --ci            # device debug
npx tauri android build --apk --split-per-abi --target aarch64 x86_64 --ci             # release APKs
```

Notes:

* `gen/android` was generated with `tauri android init` and then adjusted:
  * `app/build.gradle.kts`: `namespace`/`applicationId = "studio.recpro.desktop"`, `minSdk = 26`,
    `packaging.jniLibs.useLegacyPackaging = true`, `rootDirRel = "../../../../"`, release build
    signed with the local debug keystore for sideloading.
  * `AndroidManifest.xml`: `RECORD_AUDIO`, `WAKE_LOCK`, optional microphone feature, and the
    `androidx.core.content.FileProvider` (`${applicationId}.fileprovider`) with
    `res/xml/file_paths.xml` (external/cache paths plus `<root-path>` for the app data folder used by
    "Open with…").
  * `MainActivity.kt`: runtime microphone permission on the UI thread, JNI activity hooks, emulator
    software WebView layer, system-bar inset forwarding, SAF main-storage picker/copy helpers
    (`pickMainStorageFolder`, `saveFileToTree`, `releaseTreePermission`) and `openFileWith`.
* Native libraries under `app/src/main/jniLibs/<abi>/`:
  * `libffmpeg.so` — FFmpeg 9.1 executable for Android from Tyrrrz/FFmpegBin
    (`ffmpeg-android-arm64.zip` → `arm64-v8a`, `ffmpeg-android-x64.zip` → `x86_64`), renamed to
    `lib*.so` so Android packages it as a native library;
  * `libc++_shared.so` — from the NDK
    (`toolchains/llvm/prebuilt/windows-x86_64/sysroot/usr/lib/<triple>/libc++_shared.so`).
  * Those four prebuilt `.so` files (46/55 MB `libffmpeg.so` and 1.5/1.7 MB `libc++_shared.so`) are
    committed to this repository; `app/.gitignore` ignores `jniLibs/**/*.so` for the generated
    `librecpro_lib.so` symlink, so the prebuilts are added explicitly.
  * `librecpro_lib.so` in each ABI folder is a symlink created by `tauri android build` (recreated on
    every build; not committed).
  * The prebuilt FFmpeg binaries are 4 KB-page aligned. On 16 KB-page arm64 devices Android 15+ may
    refuse to load them; rebuild FFmpeg with the NDK r28+ linker (16 KB alignment) for those
    devices.
* The release build type is signed with the debug keystore by default for sideloading; replace it
  with a private signing config before distributing.
* The Gradle wrapper downloads Gradle 9.9.2 from `services.gradle.org`. If that is slow, unpack
  `gradle-9.9.2-bin.zip` into `~/.gradle/wrapper/dists/gradle-9.9.2-bin/<wrapper-hash>/gradle-9.9.2/`
  and create the `gradle-9.9.2-bin.zip.ok` marker.

---

## Built artifacts (committed in `dist/`)

All six release files are committed under `dist/`:

| Artifact | Path | Size | SHA-256 |
| --- | --- | --- | --- |
| Windows installer (NSIS, x64) | `dist/RecorderPro-1.0.0-x64-setup.exe` | 45.09 MiB | `5C426363C3DA5416308FE8E1BFE59F4D66C1FC7B5665A115EF0A3D4B0AE797AF` |
| Android release APK, arm64 (phones/tablets) | `dist/RecorderPro-1.0.0-arm64.apk` | 25.45 MiB | `820D6977B9000783B8AC3B165B404E8BF14DBEC7D6ADDD6AD695BB9C6C845472` |
| Android release APK, x86_64 (emulators) | `dist/RecorderPro-1.0.0-x86_64.apk` | 26.45 MiB | `2C88214E025C479DDC48F7334B33354ED8E0C95D44009C59E07ECC6CAF1EE4B0` |
| Linux AppImage, x86_64 (universal) | `dist/RecorderPro-1.0.0-x86_64.AppImage` | 97.86 MiB | `1E459906E83AEC661C3FBDDB169EDF200DFD22C5280A70DE8FB8B49062D4109A` |
| Linux RPM, x86_64 | `dist/RecorderPro-1.0.0-x86_64.rpm` | 2.52 MiB | `9A88886AD54511B8D4A49637637811435D1890F0CDBC0B9C12B664DDEECB20B3` |
| Linux DEB, amd64 | `dist/RecorderPro-1.0.0-amd64.deb` | 2.51 MiB | `794E23A22D1069FA0595A9E8A8CA53961802F8909A339B404BA475E43BEEE774` |

The Windows portable binary (`src-tauri/target/release/recpro.exe` + extracted
`resources/bin/ffmpeg.exe`) is a local build output and is not committed. The Windows build input
`src-tauri/resources/bin/ffmpeg.exe` (193 MB, over GitHub's 100 MiB file limit) is stored in the
repository as `src-tauri/resources/bin/ffmpeg.exe.zip` (69.12 MiB, SHA-256
`4AF279286BBDD36CC6413D1D969BEBF5905D5B88EA2FCD90DAF0B0EF13A0A9DE`); expand it before a Windows
build as shown above.

Debug APKs (`npx tauri android build --debug --apk --split-per-abi --target aarch64 --ci`) are
build intermediates and are not shipped in `dist/`.

Both Android APKs declare package `studio.recpro.desktop`, versionName `1.0.0`, versionCode
`1000000`, label **Recorder Pro**, and `RECORD_AUDIO` / `WAKE_LOCK`. Their `lib/` folders contain
only `libc++_shared.so`, `libffmpeg.so` and `librecpro_lib.so` (a stale pre-rename library was
removed from `jniLibs`). They are compressed with `useLegacyPackaging = true`; the native libraries
are extracted on install. Release APKs are signed with the local Android debug keystore for
sideloading.

After the final builds and verification, the project build caches were removed locally
(`src-tauri/target/debug`, `src-tauri/target/x86_64-linux-android`,
`src-tauri/target/aarch64-linux-android`, `gen/android/app/build`, `gen/android/.gradle`,
`gen/android/build` — about 10.2 GB at that point). They are not part of the repository;
`node_modules`, generated schemas and the local `_analysis/` verification harness are excluded too.
Sources, `scripts/`, `dist/`, the Android jniLibs inputs (`libffmpeg.so`, `libc++_shared.so`) and
`ffmpeg.exe.zip` are kept in the repository; debug builds and the per-ABI `librecpro_lib.so` symlinks
are recreated by the next `tauri android build`.

---

## Verification (this round)

### Linux desktop

* Linux bundles were built from this source with `scripts/build-linux.sh` (Tauri config merged from
  `src-tauri/tauri.linux.conf.json`): AppImage, RPM and DEB are in `dist/`.
* Package metadata was re-checked in the published files: the DEB is `Package: recorder-pro`,
  `Version: 1.0.0`, `Architecture: amd64`, `Depends: ffmpeg, libwebkit2gtk-4.1-0, libgtk-3-0`; the RPM
  is `recorder-pro-1.0.0` x86_64 with `ffmpeg` + GTK/WebKitGTK dependencies; the AppImage is an
  x86_64 ELF. The AppImage bundles WebKitGTK/GTK but no FFmpeg (system `ffmpeg` is used).
* The per-user installer/uninstaller flow (AppImage extraction, launcher, desktop entry, icon,
  uninstall) was verified in the Linux build environment. Audio capture/playback was not exercised on
  Linux audio hardware there, and the Linux binaries were not re-executed on Windows.

### Desktop (debug build + final release build, WebView2 over CDP)

* `cargo test`: 8/8 pass — name formats, sanitizer, stretch ratios, Opus rate/bitrate argument
  mapping, plus the edit-tool helpers (default stem names, fade length/auto/clamp, normalize
  gain limits, cleanup preset chains including the Voice preset without makeup gain).
* **Recording matrix — all 7 formats × all 9 sample rates (8000…48000 Hz):** 63/63 files created,
  decoded with the bundled FFmpeg (exit 0), correct codec, requested sample rate (Opus reports
  48000 Hz), mono channel, sane duration (~0.8 s) and non-zero size. Confirmed before fixes:
  OPUS failed at 11025/22050/32000/44100 Hz and OGG at 8/11.025/12/24 kHz showed huge durations;
  both fixed and re-verified.
* **Channels — 7 formats × Mono / Stereo / Mono ×2 at 48000 Hz:** 21/21 decode OK, expected 1/2/2
  channels.
* **Bitrate / quality edge matrix:** 97/97 decode OK — MP3 and WMA at 8000/16000/44100/48000 Hz ×
  24/32/56/64/128/192/320 kbps; OPUS and M4A at 8000/24000/44100/48000 Hz × 24/64/128/320 kbps;
  OGG q1/q5/q10 at 8000/22050/48000 Hz. OPUS 320 kbps mono and 44.1 kHz now work (clamped/mapped);
  no failures.
* **Known-source conversion matrix:** 3 s stereo 440+660 Hz tone converted to WAV 48k, MP3 48k
  192k, OGG 44.1k q6, WMA 44.1k 192k, FLAC 48k, OPUS 44.1k→48k 128k, M4A 48k 128k, OGG 8k q4,
  OPUS 22.05k→24k mono; all decode, keep ~-21 dB signal level and expected codec/rate/channels/bitrate.
* **Short OGG (8 kHz mono, ~0.65 s):** inline tags written during encode, duration 0.65 s; metadata
  edit (title/artist/album/comment) keeps duration ~0.7 s and writes the new tags.
* **Preview mode:** discards the temporary take (file null, folder unchanged).
* **Auto-convert:** WAV 48k mono recording automatically converted to OGG 44.1k mono, original kept.
* **Live recording / overwrite / compact group (t12):** 271 draw calls in 1.221 s at display refresh
  rate, 120 live peaks consumed, elapsed advanced 1.208 s; paused trim to 1.516 s, resume, stop →
  saved 3.266 s (~1.52 s kept prefix + 1.75 s new tail); compact 390×844 toast inside viewport and
  the top-right mic/settings buttons 40×40 with 0 px icon offsets; no console errors.
* **Follow-up UI, mic and edit-tool test (`t18_follow.js`, 50/50 pass):**
  * Compact 411×914: top-right `#btnMicMobile` + settings (old library button gone), bottom bar
    New · Files · Edit · Options; mic sheet opens with system default + named inputs, rescan, check
    mark, and an invalid device is rejected.
  * Mic preference end-to-end: choosing a named mic marks it, shows a toast and dot, persists
    `pref_input_device`; a recording started afterwards reports that mic in live/status; after stop
    the status and sheet follow the saved preference; switching back to system default clears the dot
    and preference.
  * Permanent edit mode on/off: the tools panel moves under the shrunken waveform, 18 tiles are on
    screen in 3 columns at 411×914, fits with no clipping or scroll at 390×844 and 360×800, 4 columns
    and 54 px tiles on an 800×1280 tablet; Done restores the normal deck.
  * Fade in/out dialogs (auto placeholder, empty = automatic), cleanup dialog (4 presets with
    descriptions), insert-silence dialog with cursor position, normalize and reverse.
  * FFmpeg-verified outputs: fade in raises from silence, fade out falls to silence, normalized peak
    about −1 dBFS, reverse swaps loud/quiet halves, silence gap below −70 dB with +0.5 s duration,
    cleanup lowers white-noise level ≥ 1 dB; originals kept (10 library entries).
  * No console exceptions or errors.
* **Edit fidelity and marker test (`t19_stereo_preserve.js`, 14/14 pass):** edits of an open 48 kHz
  stereo WAV keep 48 kHz stereo PCM (fade in, normalize, reverse, automatic fade out, crop); markers
  placed at ~0.5 s and ~1.5 s are mirrored by reverse and shifted by inserted silence (B stays,
  A 1.5 s → 2.0 s), and crop keeps markers inside the selection; the light, medium and strong cleanup
  presets also write valid 48 kHz stereo WAVs.
* **UI checks (t17, 13/13):** About shows `1.0.0 · First version`, data folder
  `…\studio.recpro.desktop`, no legacy branding or Speex text; Record panel 7 formats / 9 rates /
  3 channel modes / 15 bitrates; Convert panel and Convert context dialog list 7 formats without
  Speex; UI-driven OPUS 44.1k stereo 128k conversion produced a valid 48 kHz stereo Opus file
  (121 KB, 4.01 s).
* **Content checks (t16, 14/14):** 9-case conversion matrix, short OGG inline tags/metadata,
  preview mode discards the take, auto-convert WAV→OGG keeps the original; no console errors.
* Release-build reruns (after the Android main-storage / Open with round): `t18_follow` 50/50,
  `t19_stereo_preserve` 14/14, `t17_ui` 13/13, `t16_content` 14/14, `t12_new` pass (no console errors).

### Android

* **Real tablet: Lenovo Idea Tab Plus (TB361ZU), Android 16 (SDK 36), arm64-v8a, 1600×2560 @ 320 dpi
  (1280×800 landscape desktop layout; 800×1280 portrait compact layout).** The existing release build
  (signed with the same debug keystore) was updated in place, so the user's data stayed intact
  (original `20261229_095517.wav`, 44.2 s, and settings).
* **Debug arm64 APK (WebView devtools over USB, CDP):**
  * **Main storage picker:** Settings → Storage → **Choose folder…** launched Android DocumentsUI;
    `Documents/RecProTestMain` was picked (USE THIS FOLDER → ALLOW). The app stored
    `pref_main_tree = content://com.android.externalstorage.documents/tree/primary%3ADocuments%2FRecProTestMain`,
    `pref_main_name = RecProTestMain`, `pref_main_path = Internal storage/Documents/RecProTestMain`;
    the settings card re-rendered with Change folder… / Stop using / auto switch / Copy all and a
    toast `Main storage: Internal storage/Documents/RecProTestMain`.
  * **Auto-save to main storage:** with the default recording settings (WAV 48 kHz mono), Stop saved
    `20261229_184518.wav` (3.73 s, 358,430 B) in the library and copied it to
    `/sdcard/Documents/RecProTestMain/20261229_184518.wav` (identical SHA-256; FFmpeg decode:
    pcm_s16le 48 kHz mono 3.73 s). After killing and relaunching the app (and reinstalling the
    updated debug APK) another take `20261229_184748.wav` was auto-copied too — the persisted SAF
    permission works across restarts.
  * **Auto-save off:** unticking "Save new recordings to main storage" in the settings card made the
    next take (`20261229_184553.wav`) library-only: no copy in the folder, no main-storage toast.
  * **Manual copy:** the file menu shows Open with… / Save to main storage; copying `20261229_184553.wav`
    and the older user recording via the menu worked, re-exporting an already copied file returned
    the same file without duplicating it, and "Copy all recordings to main storage" copied all 4
    files; running it again left the folder at 4 files.
  * **Change folder / Stop using / Cancel:** changing to `Documents/RecProTestMain2` updated the
    stored URI/path and the new take `20261229_184859.wav` went only to the new folder. Stop using
    cleared tree/name/path, released the grant, showed "No folder chosen yet" and removed the Copy
    all button; the next take (`20261229_184924.wav`) had no main copy or toast. Cancelling the
    picker left `picking = false`, the previous setting unchanged and no error toast.
  * **Settings listener bug found and fixed:** the settings modal attached click/change handlers to
    the shared `#modalBody`; reopening Settings stacked them. After four opens one click on Copy all
    ran three times (three identical toasts/export passes). `settings.js` now aborts the previous
    listeners with `AbortController` when the modal closes or reopens; the retest produced one toast,
    one copy pass and a restored button label.
  * **Layouts:** portrait 800×1280 compact: top-right microphone + Settings (40×40), bottom bar
    inside the screen, edit mode waveform 230 px, 4-column grid, 18/18 tiles on screen, mount
    `scrollHeight == clientHeight` (719 px), the Open with… tile launches the ZUI chooser; the mic
    sheet lists 6 inputs inside the viewport; Done returns tools to the dock. Landscape 1280×800
    desktop layout: the Tools dock has 18 tools in a 6-column grid (the dock scrolls at this height,
    so the last row is reached by scrolling — Open with… is also in the file menu / topbar More);
    the sidebar row menu shows Play · Open with… · Save to main storage · Rename · … · Delete.
  * **Open with…:** FileProvider content URI + chooser. The Lenovo resolver listed AudioLab, Files by
    Google, Mini Player, NFile, Pixel Music, PixelPlayer; choosing PixelPlayer opened
    `com.theveloper.pixelplay/.ExternalPlayerActivity`, which displayed the recording name and
    duration and played it; Back returned to Recorder Pro. No FileUriExposedException in logcat.
* **Final arm64 release APK (non-debuggable, `tb16_release.js`, 13/13):** installed over the debug
  build on the same tablet; `Documents/RecProTestRel` was picked through DocumentsUI; the
  UI-recorded `20261229_191426.wav` (345,022 B, decodes as pcm_s16le 48 kHz mono 3.59 s) appeared in
  the shared folder automatically; the Tools panel exposes Open with…, the file menu offers
  Open with… / Save to main storage, the chooser listed the players and PixelPlayer opened the
  recording; Back returned; logcat had no crashes, FileUriExposed or app ANRs. Test data was removed
  afterwards and the user's original recording stayed intact.
* **x86_64 release APK:** built from the same sources; `aapt2` confirms package
  `studio.recpro.desktop`, versionName 1.0.0 (1000000), label Recorder Pro, `x86_64`, permissions
  `RECORD_AUDIO` / `WAKE_LOCK` / `INTERNET`; the APK `lib/` contains only `libc++_shared.so`,
  `libffmpeg.so`, `librecpro_lib.so`. Not executed this round (the arm64 release APK was tested on
  the connected tablet).
* **Earlier emulator round (unchanged code paths, still valid):** compact mic sheet/edit tools
  `and_t7_ui.js` 17/17, mobile edit operations `and_t8_ops.js` 11/11 + FFmpeg decode 7/7, emulator
  release `and_t11_release_ui.js` 20/20, 38/38 Android codec matrix, tap-to-cursor fix, boot retry.

---

## Known limitations

* The desktop test machine's microphone is nearly silent in this environment; real-signal codec
  verification uses a known synthetic tone through the conversion pipeline, while physical-device
  recording is exercised on the Lenovo tablet (real mic capture, very quiet room in the test).
* No Speex format is offered: the bundled FFmpeg builds do not encode Speex. All seven listed
  formats work.
* Android import, desktop-style custom library folders and the cover picker are not available
  (hidden or clear message). The **Main storage** folder is chosen with the system folder picker
  (SAF): finished recordings are copied there as normal shared files, and the app library keeps its
  private working copy for playback, editing and markers. If the chosen folder becomes unavailable
  the recording is still kept in the library and a warning is shown. Release builds do not expose
  WebView devtools. On short landscape screens (e.g. 1280×800 tablet landscape) the Tools dock
  scrolls, so its last row is reached by scrolling; Open with… is also in the file menu (⋮) and the
  topbar More menu. "Show in folder" and a share sheet are not available on Android; "Copy path"
  still works.
* Preview mode discards preview takes on stop instead of offering a separate validate step.
* AGC / noise suppressor / echo canceler are Rust approximations tuned for transparency rather than
  bit-exact behavior of any other audio stack.
* The Android FFmpeg prebuilt is 4 KB-page aligned and lacks Rubber Band (stretching uses the
  atempo/asetrate chain).
* Desktop volume is a 0–100 % software gain rather than the system mixer.
* Repository contents: sources, `scripts/`, docs and the six installers in `dist/`. Local build
  caches, `node_modules`, generated schemas and the `_analysis/` verification harness are not
  committed. The Windows `ffmpeg.exe` input is committed compressed (`.zip`) because the raw 193 MB
  file exceeds GitHub's 100 MiB limit; Linux uses system `ffmpeg` and needs no bundled binary.
  Android prebuilt `libffmpeg.so`/`libc++_shared.so` files are committed; generated Android files
  (`generated/`, `assets/tauri.conf.json`, `tauri.properties`, `tauri.build.gradle.kts`, `librecpro_lib.so`)
  are recreated by `tauri android build`.
