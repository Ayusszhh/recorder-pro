# Recorder Pro

**Version 1.1.0**

Field recorder and waveform editor for **Windows desktop**, **Linux desktop** and **Android**, built
with **Rust + Tauri 2**.

> **Linux desktop users:** see **[LINUX_INSTALL.md](LINUX_INSTALL.md)** for the build and
> installation guide (per-user installer, AppImage, DEB, RPM) and troubleshooting.

---

## What's new in 1.1.0

* **Double-click / double-tap resets sliders.** Every slider â€” Record (quality, gain, skip silence),
  Play (volume, tempo, pitch, playing rate), Convert (quality), Settings (conversion quality) and the
  Convert / Time-stretching dialogs â€” resets to its default value when double-clicked on desktop or
  double-tapped on touch screens. Dragging a slider never triggers a reset, and the reset fires the
  normal `input` / `change` events so labels, previews and saved settings follow immediately.
* **Desktop microphone switcher.** A microphone picker in the top bar lists the system default and
  every input the OS reports, with Rescan, the active input badge, the saved selection and persistence
  across restarts (the same picker data the compact sheet already used).
* **Windows microphone tips.** On Windows desktop an **(i)** button next to the microphone picker
  explains how to open Windows Settings and turn off audio enhancements so recordings stay clean.
* **Copy cleanup.** Removed marketing badges from the UI, About panel, package metadata and
  documentation; functional names (the Android `Private` folder, private-storage settings and
  warnings) are unchanged.

---

## What is inside

| Layer | Technology |
| --- | --- |
| Core engine | Rust (edition 2021) â€” `recpro_lib` |
| Audio I/O | cpal 0.16 â€” WASAPI on Windows, ALSA on Linux, AAudio on Android |
| Codecs / filters / tags | FFmpeg executable (GPL) driven by the Rust engine â€” bundled on Windows/Android, system `ffmpeg` on Linux |
| Shell | Tauri 2 (WebView2 on Windows, WebKitGTK on Linux, Android WebView on Android) |
| UI | Dependency-free HTML / CSS / JavaScript (no bundler) |
| Languages | 21 interface languages, including RTL layout for Arabic and Persian |

### Recording

* **Sample rates:** 8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000 Hz.
  The microphone is captured at the device's native mix rate and resampled during encoding.
* **Formats (7):**

  | Format | Codec | Lossless | Options |
  | --- | --- | --- | --- |
  | WAV | PCM 16-bit | yes | â€” (direct file when rate/channels match the device) |
  | MP3 | LAME (`libmp3lame`) | no | bitrate 24â€“320 kbps |
  | OGG Vorbis | `libvorbis` | no | quality 1â€“10 |
  | WMA | WMA v2 (`wmav2`) | no | bitrate 24â€“320 kbps |
  | FLAC | `flac` | yes | â€” |
  | OPUS | `libopus` | no | bitrate 24â€“320 kbps (mono capped at 256 kbps) |
  | M4A (AAC) | native `aac` (AAC-LC) | no | bitrate 24â€“320 kbps |

* **Channels:** Mono, Stereo, Mono Ã—2 (dual mono; encoded as two identical channels).
* **Format edge cases handled explicitly:**
  * Opus only supports 8 / 12 / 16 / 24 / 48 kHz. Other requested rates are mapped to the nearest
    supported rate (8, 11.025, 12 kHz â†’ 12 kHz where needed; 22.05 kHz â†’ 24 kHz; 32 / 44.1 / 48 kHz
    â†’ 48 kHz). `.opus` files always report 48000 Hz on decode, as required by Opus.
  * Opus mono is clamped to 256 kbps, the codec's per-channel maximum; stereo accepts 320 kbps.
  * MP3 at 8 / 11.025 / 12 kHz uses valid MPEG-2.5 bitrates (LAME encodes e.g. a 128 kbps request as
    64 kbps at those rates).
  * OGG Vorbis tags are written during the initial encode, never by stream-copy remuxing. Very short
    Vorbis files whose remux would wrap the Ogg granule position are automatically re-encoded when
    editing metadata; the duration stays correct.
* **Capture processing:** software gain (-20â€¦+20 dB), AGC approximation, noise suppressor
  approximation (80 Hz high-pass + STFT gate), echo canceler approximation (NLMS), skip silence
  (threshold, pre-roll, post-roll), preview mode (temp WAV, discarded on stop), time limit,
  backing track playback, keep-awake lock.
* **Transport:** pause/resume, split while recording, paused-recording overwrite (pause, tap or drag
  the live waveform to trim from that point, then resume â€” the old tail is overwritten), time-limit
  auto-stop, auto-convert after recording (optional delete of original after verification).
* **Microphone switcher:** on desktop, the microphone picker in the top bar (`#btnMicDesktop`) opens
  a centered picker overlay; on compact layouts the microphone button opens the bottom sheet. Both
  list the system default plus every input the OS reports (Rescan refreshes the list) and share the
  same state. The choice is saved as `pref_input_device`; the active input carries the row check and
  the button shows a small dot when a custom input is selected. A recording in progress keeps the
  input it started with â€” the "In use now" badge and note say that a new choice applies to the next
  take â€” and every new take starts on the saved input. If that device disappears, the engine falls
  back to the system default and the status text follows the real input again after stop.
* **Windows microphone tips:** on Windows desktop only, an **(i)** button next to the picker opens a
  short guide (Win + I â†’ System â†’ Sound â†’ Input â†’ Audio enhancements) for disabling Windows audio
  processing that would otherwise color the recording.
* **Android main storage (shared folder):** Settings â€º Storage (also reachable from the Files folder
  menu) â†’ **Choose folderâ€¦** opens the system folder picker (Storage Access Framework). The chosen
  folder is kept with a persisted read/write grant. With **Save new recordings to main storage** on
  (the default), every finished recording â€” after auto-convert when enabled â€” is copied into that
  folder as a plain file any player or file manager can open. **Change folderâ€¦** releases the old
  grant and picks a new folder, **Stop using** clears the setting and its grant, **Copy all
  recordings to main storage** copies the library folder (already-copied files are skipped, not
  duplicated), and each file menu has **Save to main storage**. The app library keeps its private
  working copy for playback and editing.
* **Open withâ€¦ (Android):** the file context menu and the last Edit tool tile (where desktop builds
  show "Show in folder") open the recording in another installed app (music player, file managerâ€¦)
  through the app's FileProvider, an `ACTION_VIEW` intent with a read grant and the system chooser.
  In-app playback is paused first.
* **Tags:** default artist/album/comment and optional cover art, written with FFmpeg each time a
  recording is saved.
* **Recovery:** interrupted takes left in the cache are recovered on start-up and reported.

### Playback and time-stretching

* Files are decoded by FFmpeg to f32 stereo at 44.1 kHz and played through cpal with accurate seek,
  selection playback, loop-on-selection, invert-selection, 0â€“100 % volume and live time-stretching.
* Tempo, pitch, playing rate and speech mode use SoundTouch-style ratios:
  `tempoRatio = (1 + tempo/100) * (1 + rate/100)`, `pitchRatio = 2^(pitch/12) * (1 + rate/100)`,
  duration factor `1 / tempoRatio`.
  * Windows: FFmpeg Rubber Band filter (`rubberband=tempo=â€¦:pitch=â€¦[:formant=preserved]`).
  * Android: the bundled FFmpeg has no Rubber Band, so the engine uses `asetrate` + `aresample` +
    chained `atempo` stages with the same ratios.

### Editing and conversion

* Every operation writes a work file, validates it, then moves it to a unique final name; the source
  is only removed after the result has been verified.
* Supported operations: convert (7 formats, 9 rates, 3 channel modes, bitrate/quality options),
  crop selection, cut selection, merge (mix, auto-limited), concatenate (ordered join), time-stretch
  export, rename, delete, copy/cut/paste clipboard, metadata tags + cover art, ringtone copy
  (MP3 44.1 kHz mono 192 kbps into `<current folder>/Ringtones`), and six whole-file / insert tools:
  * **Fade in / Fade out** â€” FFmpeg `afade`; the length is entered in seconds or left empty for
    automatic length (1.5 s or a quarter of the file, whichever is shorter), clamped to 20 msâ€“file
    length.
  * **Normalize** â€” measures the peak (`volumedetect`) and lifts it to âˆ’1 dBFS, capped at Â±40 dB;
    silent files (peak â‰¤ âˆ’90 dB) are rejected with a clear message.
  * **Reverse** â€” `areverse`; markers are mirrored (`time = duration âˆ’ time`) and re-sorted.
  * **Insert silence** â€” inserts 10 msâ€“1 h of silence (`anullsrc`, resampled to the file's rate and
    channel layout) at the current cursor position; markers at or after the cursor shift by the
    inserted length.
  * **Cleanup** â€” four presets built from high-pass + FFT denoise (`afftdn`): Light, Default, Strong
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
* **Desktop top bar:** status chip, a **microphone picker** showing the current input name (centered
  picker overlay, closes on Esc, scrim click or Done) and, on Windows, the microphone **(i)** tips
  button. Both are hidden in compact layouts.
* **Sliders reset on double-click / double-tap:** all range inputs carry `data-default`; a global
  delegated handler in `dialogs.js` (`D.initRangeDoubleTap`, `D.resetRange`) detects two stationary
  taps within 400 ms / 12 px slop / 26 px distance, applies a small ghost-tap tolerance when a label
  change shifts the track, and dispatches `input` + `change` so every existing listener runs. A
  `dblclick` fallback covers synthetic clicks. Right-click, drags, disabled sliders and other
  controls never reset.
* Canvas waveform with played/unplayed coloring, time grid, selection handles and drag-move,
  loop/invert overlay, markers (double-click to add, drag, label, nudge, delete), hover time, zoom
  (wheel / Ctrl-wheel, 100 %â€“30000 %), pan (Shift-wheel or drag in overview) and overview mini-map.
* **High-refresh rendering:** the animation loop and live waveform run on every
  `requestAnimationFrame` (no 33 ms throttle). The live view uses a fixed 9â€“18 s window that scrolls
  once full and receives incremental peaks from the engine every ~20 ms (`get_live_frame` with a
  generation counter). File waveforms, selection layers and the overview are cached offscreen and
  composited per frame.
* **Flat, expressive controls:** solid tonal squircle transport button, flat theme-aware buttons
  with state-layer hovers (no gradients), spring press feedback and compositor-only motion.
* **8 themes:** Console (dark), Studio (light), Midnight, Ember, Forest, Orchid, Paper (light), Ice
  (light), chosen from a visual grid in Settings â†’ Interface (`pref_theme` 1â€“8). All palettes define
  explicit waveform-button contrast (`--wave-ink`).
* **Compact mode** for phones and portrait tablets (and short landscape phones), toggled by
  `ui/mobile.js` using `(max-width: 900px) and (orientation: portrait), (max-width: 1000px) and
  (max-height: 520px)`:
  * Slim top bar with title, format/rate summary, and 40 px squircles on the top-right: the
    **microphone switcher** (dot marks a custom input) and Settings. The waveform deck fills the screen.
  * One compact transport (primary record/play, time, play/pause, stop) and a bottom bar
    (New Â· Files Â· Edit Â· Options). Files opens the library sheet with its file-count badge; Options
    opens Record/Play/Edit/Convert panels as bottom sheets.
  * **Microphone sheet (compact):** system default plus named inputs, selected check, "In use now"
    badge on the live input, Rescan, and Done; while recording it notes that a new choice applies to
    the next take.
  * **Permanent edit mode (Edit):** the waveform shrinks to 140â€“180 px (160â€“230 px on â‰¥640 px
    tablets) and the full editing panel â€” selection readout, nudge row and 18 tool tiles including
    Fade in, Fade out, Normalize, Reverse, Cleanup and Insert silence â€” stays on screen below it, in a
    3-column grid on phones (4 columns on â‰¥640 px); on Android the desktop-only Show in folder tile
    becomes **Open withâ€¦**. Done restores the normal compact view.
  * Toasts center below the top bar and clamp to the viewport width.
* **Android system bars:** Android 15+ draws apps edge-to-edge. `MainActivity` forwards real
  status-bar, navigation-bar and cutout insets to the page as `--safe-top/right/bottom/left` CSS
  variables (falling back to `env(safe-area-inset-*)` elsewhere), so headers, toasts, sheets and
  bottom buttons never sit under the clock, battery icons or gesture pill.
* Keyboard shortcuts: `Space` play/pause (or pause/resume recording; starts recording when idle),
  `R` start/stop recording, `S` split while recording, `M` marker at playhead, `â†/â†’` seek âˆ“/Â±1 s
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
| "Open withâ€¦" | â€” (in-app playback only) | `FileProvider` content URI + `ACTION_VIEW` system chooser, so any installed player or file manager can open the recording |
| "Show in folder" | Explorer `/select` | not available; the same Edit tool tile becomes "Open withâ€¦" |
| Import / custom folders / cover picker / backing-track picker | OS dialogs (`rfd`) | not available (hidden or clear message); backing track can be set from the selected library file, covers can be removed/kept, and files placed into the app folders are listed automatically |
| Microphone permission | OS privacy setting | `MainActivity` shows the system `RECORD_AUDIO` dialog on first launch; pressing record without the grant shows a message and re-requests it |
| Volume | 0â€“100 % software gain in the playback engine | same |
| Network permission | not declared | `INTERNET` is declared by the Tauri Android template because the WebView loads the bundled UI from `http://tauri.localhost`; the Rust engine only records, plays and processes local files |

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
  package.json                    Tauri CLI scripts (dev / build / android), version 1.1.0
  ui/
    index.html, styles.css        app shell, tokens, 8 themes, safe-area variables, compact mode
    icons.js                      SVG icon set + morphing transport icon
    i18n.js                       21 languages (Recorder Pro strings)
    core.js                       i18n, state, Tauri bridge, formatters, toasts, modals
    library.js                    folders, file list, selection, clipboard, context menu, file ops
    wave.js                       waveform/overview canvas, cached layers, overwrite scrub, markers
    dialogs.js                    rename, convert, order (merge/concat), stretch export, time limit, backing,
                                  seconds prompt, fade, insert-silence, cleanup-preset and mic-tips dialogs;
                                  slider double-tap reset handler (initRangeDoubleTap / resetRange)
    metadata.js                   tag/cover editor
    settings.js                   settings modal (6 tabs + theme grid + About)
    deck.js                       file loading, transport state machine, live-frame feed, overwrite, recording, playback
    mobile.js                     compact mode controller: bottom sheets, microphone switcher, permanent edit mode,
                                  mobile bar, top-bar mic dot/badges
    panels.js                     Record / Play / Edit / Convert dock bindings
    app.js                        boot, recovery dialog, shortcuts, error handling
  src-tauri/
    Cargo.toml                    package `recpro` â†’ `recpro_lib` (staticlib/cdylib/rlib) + `recpro.exe`
    src/lib.rs                    shared entry point (desktop + mobile entry point)
    src/main.rs                   Windows entry point
    src/android.rs                JNI helpers (native lib dir, mic permission, clipboard, wake lock)
    src/commands.rs               AppState + Tauri commands (bootstrap, files, playback, recording,
                                  live frame, overwrite, markers, metadataâ€¦)
    src/edit_cmds.rs              convert/edit/ringtone/rename/delete/paste/import/share/reveal
    src/ops.rs, ffmpeg.rs         FFmpeg arguments, probing, tags, peaks, stretch filters, OGG handling
    src/audio.rs                  cpal recorder (gain/AGC/NS/AEC/skip-silence/overwrite) + playback + live peaks
    src/settings.rs               defaults, folders, name formats, stretch ratios
    tauri.conf.json               productName Recorder Pro, version 1.1.0, identifier studio.recpro.desktop
    tauri.android.conf.json       Android overrides (no desktop ffmpeg resource, minSdk 26)
    tauri.linux.conf.json         Linux overrides (deb/rpm/AppImage bundles, no Windows ffmpeg resource, ffmpeg dependency)
    gen/android/                  Gradle/Kotlin project
      app/build.gradle.kts        namespace/applicationId studio.recpro.desktop
      app/src/main/java/studio/recpro/desktop/MainActivity.kt
      app/src/main/jniLibs/       libffmpeg.so + libc++_shared.so per ABI (arm64-v8a, x86_64)
  scripts/build-linux.sh          build deb/rpm/AppImage from source and copy them to dist/
  scripts/install-linux.sh        universal per-user Linux installer / uninstaller (AppImage based)
  dist/                           RecorderPro-1.1.0 installers (Windows, Android); Linux bundles built by scripts/build-linux.sh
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
  `chmod +x dist/RecorderPro-1.1.0-x86_64.AppImage && ./dist/RecorderPro-1.1.0-x86_64.AppImage`
  (use `--appimage-extract-and-run` if FUSE/libfuse2 is unavailable).
* **Fedora / openSUSE:** `sudo dnf install ./dist/RecorderPro-1.1.0-x86_64.rpm` (or `sudo zypper install ./dist/...`).
* **Debian / Ubuntu:** `sudo apt install ./dist/RecorderPro-1.1.0-amd64.deb`.

The 1.1.0 Linux bundles share the same UI/Rust sources as the Windows and Android 1.1.0 builds; run
`./scripts/build-linux.sh` on an x86_64 Linux machine to produce them in `dist/` (no Linux build
environment was available for this round, so they are not pre-committed).

Linux uses the system `ffmpeg` from `PATH` (the deb/rpm packages declare the dependency; install it
for the AppImage/installer too). Audio uses ALSA via `cpal`. The per-user installer extracts the
AppImage and needs no FUSE or root; audio capture/playback has not been exercised on Linux audio
hardware.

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
    "Open withâ€¦").
  * `MainActivity.kt`: runtime microphone permission on the UI thread, JNI activity hooks, emulator
    software WebView layer, system-bar inset forwarding, SAF main-storage picker/copy helpers
    (`pickMainStorageFolder`, `saveFileToTree`, `releaseTreePermission`) and `openFileWith`.
* Native libraries under `app/src/main/jniLibs/<abi>/`:
  * `libffmpeg.so` â€” FFmpeg 9.1 executable for Android from Tyrrrz/FFmpegBin
    (`ffmpeg-android-arm64.zip` â†’ `arm64-v8a`, `ffmpeg-android-x64.zip` â†’ `x86_64`), renamed to
    `lib*.so` so Android packages it as a native library;
  * `libc++_shared.so` â€” from the NDK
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

1.1.0 release files are committed under `dist/`:

| Artifact | Path | Size | SHA-256 |
| --- | --- | --- | --- |
| Windows installer (NSIS, x64) | `dist/RecorderPro-1.1.0-x64-setup.exe` | 45.11 MiB | `46B9E7669BA0A4158006B8639944241FB9552BC479B1E17F5759BCCDBBBB74ED` |
| Android release APK, arm64 (phones/tablets) | `dist/RecorderPro-1.1.0-arm64.apk` | 25.46 MiB | `315F64917DC0277AA50FB766C87C7239102BB93355C5CBDFCEFB252852DCEC6C` |
| Android release APK, x86_64 (emulators) | `dist/RecorderPro-1.1.0-x86_64.apk` | 26.45 MiB | `663A4EFB960B08028E1E20D54FEDAF1B66305771817E7945B698F9F0346D97A4` |

Linux 1.1.0 packages (AppImage, RPM, DEB) are not prebuilt in `dist/` this round: build them from
this source on an x86_64 Linux machine with `scripts/build-linux.sh` (see
[LINUX_INSTALL.md](LINUX_INSTALL.md)). The 1.0.0 Linux packages from the previous round were removed
from `dist/` so every committed installer is 1.1.0.

The Windows portable binary (`src-tauri/target/release/recpro.exe` + extracted
`resources/bin/ffmpeg.exe`) is a local build output and is not committed. The Windows build input
`src-tauri/resources/bin/ffmpeg.exe` (193 MB, over GitHub's 100 MiB file limit) is stored in the
repository as `src-tauri/resources/bin/ffmpeg.exe.zip` (69.12 MiB, SHA-256
`4AF279286BBDD36CC6413D1D969BEBF5905D5B88EA2FCD90DAF0B0EF13A0A9DE`); expand it before a Windows
build as shown above.

Debug APKs (`npx tauri android build --debug --apk --target aarch64 --ci`) are build intermediates
and are not shipped in `dist/`.

Both Android APKs declare package `studio.recpro.desktop`, versionName `1.1.0`, versionCode
`1001000`, label **Recorder Pro**, and `RECORD_AUDIO` / `WAKE_LOCK`. Their `lib/` folders contain
only `libc++_shared.so`, `libffmpeg.so` and `librecpro_lib.so`. They are compressed with
`useLegacyPackaging = true`; the native libraries are extracted on install. Release APKs are signed
with the local Android debug keystore for sideloading.

Build caches (`src-tauri/target`, `src-tauri/gen/android/app/build`, `.gradle`, `build`),
`node_modules`, generated schemas and the local `_analysis/` verification harness are not part of
the repository. Sources, `scripts/`, docs, `dist/`, the Android jniLibs inputs (`libffmpeg.so`,
`libc++_shared.so`) and `ffmpeg.exe.zip` are kept; debug builds and the per-ABI `librecpro_lib.so`
symlinks are recreated by the next `tauri android build`.

---

## Verification (1.1.0)

### Automated tests and desktop (Windows release + debug builds, WebView2 over CDP)

* `cargo test`: 9/9 pass — the eight 1.0.0 tests plus `load_settings_migrates_legacy_default_comment`
  (an untouched 1.0.0 `"Recorded offline with Recorder Pro."` default comment migrates to
  `"Recorded with Recorder Pro."`, while a user-customised comment is preserved).
* **1.1.0 feature suite (`_analysis/t20_v110.js`, 71/71 pass on the Windows release build; 69/69 on
  the debug build):**
  * Version badge `v1.1.0`; brand line `Recorder & waveform editor`; status bar `Engine ready`; no
    offline / no-ads / no-trackers / no-telemetry copy anywhere in the rendered app.
  * About panel shows `Version 1.1.0`, keeps the engine / license / platform / FFmpeg / data rows and
    has no offline callout, privacy row or "First version" line.
  * Every one of the 15 sliders carries the right `data-default` (11 static + 4 dialog / settings
    dynamic) and a real mouse single click changes the value, a double click resets it to the
    default, labels update and persisted settings reach disk: Record (`recQuality` 7, `gainSlider` 40
    → 0.00 dB, `skipThreshold` 105 → −15 dB, `skipBefore` / `skipAfter` 2), Play (`volumeSlider` 100,
    `tempoSlider` / `pitchSlider` / `rateSlider` 0), Convert (`convQuality` 7), Settings (`stConvQ`
    7, both labels), Convert dialog (`cvQuality` 7) and Time-stretching dialog (`seTempo` /
    `sePitch` / `seRate` 0). Each slider exposes the "Double-click or double-tap to reset" hint.
  * Native drag does not reset; 4 `input` / `change` events fire across a double-click; the
    **ghost-tap case** is verified on `rateSlider`: the first click changes the label to `+174%`,
    which widens the side column and moves the track's right edge from 1122 to 1086 px, the second
    click at 1093 px lands outside the slider (`elementFromPoint` is not the input) and still
    resets it to `0%` because the pending tap is matched to the shifted track.
  * Desktop microphone picker `#btnMicDesktop` is visible with mic + chevron icons and the current
    device name, opens a centered overlay with scrim (`aria-expanded=true`), lists `System default`
    with the live input as subtitle and `IN USE NOW` badge (no bogus empty message), has Rescan /
    Done, moves focus to Done, blocks global shortcuts (`R` does not record), closes on Escape, scrim
    click and Done, rescans, confirms + persists the selection (`pref_input_device` saved and
    survives `get_bootstrap`), and a synthetic two-input state renders `System default` + named
    inputs, picker `has-custom` class and title.
  * Windows tips button `#btnMicTips` is visible with the info icon and opens the "Clearer microphone
    audio" dialog with 4 steps (Win + I, System > Sound > Input … Audio enhancements to Off … More
    sound settings > Properties > Advanced); closes with Got it and Esc.
  * Top bar fits at 1340×860, 1100×700 and 980×660 with no horizontal overflow or overlap; compact
    800×1280 hides both desktop buttons, shows the compact mic button and keeps the compact mic
    sheet working.
* **Regression reruns on the Windows release build:** `t18_follow.js` 50/50 (also rerun on the debug
  build, 50/50), `t19_stereo_preserve.js` 14/14, `t17_ui.js` 13/13 (About assertion updated to
  1.1.0 / no marketing), `t16_content.js` 14/14, `t12_new.js` clean (live waveform smoothness,
  overwrite trim, toast geometry, no console errors).

### Android

* **Real tablet: Lenovo Idea Tab Plus (TB361ZU), Android 16 (SDK 36), arm64-v8a, 1600×2560 @ 320 dpi
  (800×1280 CSS px portrait compact layout).** Full feature verification on the **debug arm64 APK**
  through WebView devtools (CDP, port 9223) with real touch events (`Input.dispatchTouchEvent`) plus
  `adb shell input tap`:
  * Version badge `v1.1.0`, compact portrait layout active, Android flags (`isAndroid=true`,
    `isWindows=false`), desktop mic picker and Windows tips button hidden, compact mic button shown;
    no offline / tracker / telemetry copy on the home screen; About panel shows 1.1.0 with no
    marketing / privacy / First-version copy.
  * Compact mic sheet opens with `System default` (selected, check, IN USE NOW) + named inputs, no
    empty message, Rescan succeeds, Done closes the sheet.
  * All 15 sliders verified with touch: single tap changes, double-tap resets, labels update and
    persisted settings change on disk (`recQuality` 7, `gainSlider` 40, `skipThreshold` 105,
    `skipBefore` / `skipAfter` 2, `volumeSlider` 100, `tempoSlider` / `pitchSlider` / `rateSlider`
    0, `convQuality` 7, `stConvQ` 7, `cvQuality` 7, `seTempo` / `sePitch` / `seRate` 0). Touch drag
    does not reset.
  * Real `adb shell input tap` single tap changes gain to 71; two `input tap` calls 132 ms apart
    reset it to 40 / `0.00 dB`.
  * **`and_t20_v110.js` 50/50 pass, no WebView console errors.**
* **arm64 release APK (signed with the debug keystore, installed over the debug build in place so
  the user's recordings and settings stayed intact):** `tb20_v110_release.js` 14/14 pass on the
  tablet — package `versionName 1.1.0` / `versionCode 1001000`; compact home (mic/settings
  top-right, Options bottom bar); compact mic sheet with System default / Rescan / Done; Options
  sheet Software gain slider moves from `0.00 dB` to `+15.50 dB` on one `adb shell input tap` and a
  two-tap sequence (139 ms) resets it to `0.00 dB`; Settings opens with 6 tabs and no
  offline/ads/tracker/telemetry labels; empty crash buffer, no fatal/ANR log lines, and the app
  stayed in the foreground.
* **x86_64 release APK:** built from the same sources; `aapt2` confirms package
  `studio.recpro.desktop`, versionName 1.1.0, versionCode 1001000, label Recorder Pro, `x86_64`,
  permissions `RECORD_AUDIO` / `WAKE_LOCK` / `INTERNET`, and `lib/` contains only `libc++_shared.so`,
  `libffmpeg.so`, `librecpro_lib.so`. Not executed this round (the arm64 release APK was tested on
  the connected tablet).

### Earlier rounds (unchanged code paths)

* 1.0.0 verification covered the recording matrix (7 formats × 9 sample rates = 63/63, channels
  21/21, bitrate / quality edge matrix 97/97), known-source conversions, short-OGG inline metadata,
  preview, auto-convert, edit fidelity and markers, main-storage SAF flow, Open with…, and the
  emulator suites (`and_t7_ui` 17/17, `and_t8_ops` 11/11 + FFmpeg decode 7/7, `and_t11_release_ui`
  20/20). The UI / edit / recording regression suites listed above were rerun on 1.1.0.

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
  atempo / asetrate chain).
* Desktop volume is a 0–100 % software gain rather than the system mixer.
* Linux 1.1.0 packages need to be built with `scripts/build-linux.sh` on x86_64 Linux; no Linux build
  environment was available for this round, so `dist/` ships Windows and Android 1.1.0 artifacts.
* Repository contents: sources, `scripts/`, docs and the Windows + Android 1.1.0 installers in
  `dist/`. Local build caches, `node_modules`, generated schemas and the `_analysis/` verification
  harness are not committed. The Windows `ffmpeg.exe` input is committed compressed (`.zip`) because
  the raw 193 MB file exceeds GitHub's 100 MiB limit; Linux uses system `ffmpeg` and needs no
  bundled binary. Android prebuilt `libffmpeg.so` / `libc++_shared.so` files are committed; generated
  Android files (`generated/`, `assets/tauri.conf.json`, `tauri.properties`, `tauri.build.gradle.kts`,
  `librecpro_lib.so`) are recreated by `tauri android build`.
