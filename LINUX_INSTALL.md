# Recorder Pro - Linux installation guide

Recorder Pro 1.1.2 is available for **x86_64 Linux** as an AppImage, a Debian/Ubuntu `.deb` and a
Fedora/openSUSE `.rpm`, all in `dist/` and attached to the GitHub release.

All paths below are relative to the repository root (the folder containing `README.md`, `scripts/`
and `dist/`).

## 1. Install FFmpeg

Linux builds use the system `ffmpeg` for encoding, decoding, waveform generation and metadata.
The `.deb` and `.rpm` packages pull it in automatically (the RPM requires `/usr/bin/ffmpeg`); for the
AppImage or the per-user installer, install it first:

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
chmod +x scripts/install-linux.sh dist/RecorderPro-1.1.2-x86_64.AppImage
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
chmod +x dist/RecorderPro-1.1.2-x86_64.AppImage
./dist/RecorderPro-1.1.2-x86_64.AppImage
```

If FUSE 2 is missing, run it with `--appimage-extract-and-run` or use Option A.

### Option C - Debian / Ubuntu

```sh
sudo apt install ./dist/RecorderPro-1.1.2-amd64.deb
```

### Option D - Fedora / openSUSE

```sh
sudo dnf install ./dist/RecorderPro-1.1.2-x86_64.rpm      # or: sudo zypper install ./dist/RecorderPro-1.1.2-x86_64.rpm
```

Launch **Recorder Pro** from the application menu (or run `recpro` / `~/.local/bin/recorder-pro`).
Uninstall with `sudo apt remove recorder-pro` or `sudo dnf remove recorder-pro`.

## 3. Build from source (optional)

Requirements: x86_64 Linux, Rust stable, Node.js 20+, a C compiler, `pkg-config`, `ffmpeg` and the
Tauri libraries:

```sh
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev libjavascriptcoregtk-4.1-dev   # Debian/Ubuntu
npm install
./scripts/build-linux.sh
```

This writes `dist/RecorderPro-1.1.2-x86_64.AppImage`, `dist/RecorderPro-1.1.2-x86_64.rpm` and
`dist/RecorderPro-1.1.2-amd64.deb`. `src-tauri/tauri.linux.conf.json` is merged automatically and no
Windows `ffmpeg.exe` is bundled. If GitHub release downloads are blocked during AppImage bundling,
extract a type-2 AppImage runtime and set `LDAI_RUNTIME_FILE=/path/to/runtime-x86_64`.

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
9FA6B76B7D520A4479D4963FCAE8B89DE5223BF1301A7292A294BBB3B8549313  dist/RecorderPro-1.1.2-x86_64.AppImage
1A5DD37D8F11FA080AA2E891C6028D542CFB8BFB574AE0765B4F561167408F19  dist/RecorderPro-1.1.2-x86_64.rpm
D522F46ABFB981CAD95169E3A004B25DAFF83999BF0587E351E953010D67D407  dist/RecorderPro-1.1.2-amd64.deb
```

Verify with `sha256sum -c` after saving the lines above to a file in the repository root.
