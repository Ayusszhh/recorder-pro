# Recorder Pro - Linux installation guide

Recorder Pro 1.1.0 is available for **x86_64 Linux** as an AppImage, a Debian/Ubuntu `.deb` and a
Fedora/openSUSE `.rpm`, all in `dist/` (and attached to the GitHub release).

All paths below are relative to the repository root (the folder containing `README.md`, `scripts/`
and `dist/`).

## 1. Install FFmpeg

Linux builds use the system `ffmpeg` for encoding, decoding, waveform generation and metadata.
The `.deb` and `.rpm` packages pull it in automatically; for the AppImage or the per-user installer,
install it first:

| Distribution | Command |
| --- | --- |
| Debian / Ubuntu / Linux Mint | `sudo apt update && sudo apt install ffmpeg` |
| Fedora | `sudo dnf install ffmpeg` |
| openSUSE | `sudo zypper install ffmpeg` |
| Arch / Manjaro | `sudo pacman -S ffmpeg` |

## 2. Install

### Option A - Per-user installer (any distro, no root)

Extracts the AppImage under `~/.local/lib/recorder-pro` and adds a launcher, desktop entry and icon.

```sh
chmod +x scripts/install-linux.sh dist/RecorderPro-1.1.0-x86_64.AppImage
./scripts/install-linux.sh
~/.local/bin/recorder-pro
```

Install elsewhere or uninstall (recordings and settings are kept):

```sh
PREFIX="$HOME/apps" ./scripts/install-linux.sh
./scripts/install-linux.sh --uninstall
```

### Option B - Standalone AppImage

```sh
chmod +x dist/RecorderPro-1.1.0-x86_64.AppImage
./dist/RecorderPro-1.1.0-x86_64.AppImage
```

If FUSE 2 is missing, run it with `--appimage-extract-and-run` or use Option A.

### Option C - Debian / Ubuntu

```sh
sudo apt install ./dist/RecorderPro-1.1.0-amd64.deb
```

### Option D - Fedora / openSUSE

```sh
sudo dnf install ./dist/RecorderPro-1.1.0-x86_64.rpm      # or: sudo zypper install ./dist/RecorderPro-1.1.0-x86_64.rpm
```

Launch **Recorder Pro** from the application menu (or run `recpro` / `~/.local/bin/recorder-pro`).
Uninstall with `sudo apt remove recorder-pro` or `sudo dnf remove recorder-pro`.

## 3. Build from source (optional)

Requirements: x86_64 Linux, Rust stable, Node.js 20+, a C compiler, `pkg-config`, `ffmpeg` and the
Tauri libraries:

```sh
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev libjavascriptcoregtk-4.1-dev   # Debian/Ubuntu
```

Then build AppImage, RPM and DEB into `dist/`:

```sh
npm install
./scripts/build-linux.sh
```

`src-tauri/tauri.linux.conf.json` is merged automatically and no Windows `ffmpeg.exe` is bundled.
If GitHub release downloads are blocked, set `LDAI_RUNTIME_FILE=/path/to/runtime-x86_64` (extracted
from a type-2 AppImage runtime) for AppImage bundling.

## Troubleshooting

- **`ffmpeg` not found / conversions fail:** install `ffmpeg` on `PATH` or set
  `RECPRO_FFMPEG=/path/to/ffmpeg` before launching (the per-user wrapper detects `ffmpeg` on `PATH`).
- **AppImage does not start (FUSE error):** use `--appimage-extract-and-run` or Option A.
- **Scripts not executable after unzipping:** `chmod +x scripts/*.sh`.
- **Audio:** capture/playback uses ALSA via `cpal`. Make sure your sound server exposes ALSA devices.
  In the microphone picker, keep **System default** selected for headset mics that switch on the
  combo jack; Rescan refreshes the device list.
- **Other architectures:** the prebuilt packages are x86_64; build from source on the target machine.

## SHA-256 checksums

```text
99C63734F7860073EFCB88C7825590A8EF026E0C2BF21E67672FF4B10137C1BD  RecorderPro-1.1.0-amd64.deb
9CF4DC8A136188F2ABD4B8AA07A33EDA56173B1163C4A745541CFFC7BC60F802  RecorderPro-1.1.0-x86_64.rpm
48A1A53D196E929DDD4BBDD36CE7B47082D25FCA9F01EBB2CE40D73234AE8457  RecorderPro-1.1.0-x86_64.AppImage
```

Verify with `sha256sum -c` from `dist/` after saving the lines to a file.
