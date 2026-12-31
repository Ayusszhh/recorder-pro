# Recorder Pro — Linux installation guide

Recorder Pro 1.1.0 for **x86_64 Linux** is built from source with `scripts/build-linux.sh`, which
produces an AppImage, a Debian/Ubuntu `.deb`, and a Fedora/openSUSE `.rpm`.

All paths below are relative to the repository root (the folder containing `README.md`, `scripts/`
and `dist/`). If you downloaded a ZIP, extract it first and open a terminal in that folder.

## 0. Build the packages

The 1.1.0 Linux bundles are not prebuilt in `dist/`; run the build script once on x86_64 Linux
(see [README.md](README.md) → **Build → Linux desktop** for the required packages):

```sh
./scripts/build-linux.sh
```

It writes `dist/RecorderPro-1.1.0-x86_64.AppImage`, `dist/RecorderPro-1.1.0-x86_64.rpm` and
`dist/RecorderPro-1.1.0-amd64.deb`. The commands below then work as written.

## 1. Install FFmpeg

Linux builds use the system `ffmpeg` for encoding, decoding, waveform generation and metadata.
The `.deb` and `.rpm` packages pull it in automatically; for the AppImage or the per-user installer,
install it first:

| Distribution | Command |
| --- | --- |
| Debian / Ubuntu / Linux Mint | `sudo apt update && sudo apt install ffmpeg` |
| Fedora | `sudo dnf install ffmpeg` (from your enabled repos / RPM Fusion) |
| openSUSE | `sudo zypper install ffmpeg` |
| Arch / Manjaro | `sudo pacman -S ffmpeg` |

## 2. Choose an installation method

### Option A — Universal per-user installer (recommended, any distro, no root)

Works on any x86_64 Linux distribution, needs no root and no FUSE. It extracts the AppImage under
`~/.local/lib/recorder-pro` and adds a launcher, desktop entry and icon.

```sh
chmod +x scripts/install-linux.sh dist/RecorderPro-1.1.0-x86_64.AppImage
./scripts/install-linux.sh
```

Run it:

```sh
~/.local/bin/recorder-pro
```

Or launch **Recorder Pro** from your application menu. If `~/.local/bin` is not in your `PATH`, either
use the full path above or add it to your shell profile:

```sh
export PATH="$HOME/.local/bin:$PATH"
```

Install somewhere else with `PREFIX` (for example `PREFIX="$HOME/.local"` is the default):

```sh
PREFIX="$HOME/apps" ./scripts/install-linux.sh
PREFIX="$HOME/apps" ./scripts/install-linux.sh --uninstall
```

Uninstall (recordings and settings are kept):

```sh
./scripts/install-linux.sh --uninstall
```

### Option B — Standalone AppImage

```sh
chmod +x dist/RecorderPro-1.1.0-x86_64.AppImage
./dist/RecorderPro-1.1.0-x86_64.AppImage
```

If running the AppImage fails with a FUSE error (`libfuse2` missing), start it with:

```sh
./dist/RecorderPro-1.1.0-x86_64.AppImage --appimage-extract-and-run
```

…or use Option A, which extracts the AppImage and needs neither FUSE nor root.

### Option C — Debian / Ubuntu (`.deb`)

```sh
sudo apt install ./dist/RecorderPro-1.1.0-amd64.deb
```

Launch with `recpro` or **Recorder Pro** in the application menu. Remove with:

```sh
sudo apt remove recorder-pro
```

### Option D — Fedora / openSUSE (`.rpm`)

```sh
sudo dnf install ./dist/RecorderPro-1.1.0-x86_64.rpm
# openSUSE:
sudo zypper install ./dist/RecorderPro-1.1.0-x86_64.rpm
```

Launch with `recpro` or **Recorder Pro** in the application menu. Remove with
`sudo dnf remove recorder-pro` (or `sudo zypper remove recorder-pro`).

## 3. Build from source (details)

Requirements: x86_64 Linux, Rust stable (`rustup`), Node.js 20+, a C compiler, `pkg-config`, `ffmpeg`,
and the Tauri Linux libraries:

```sh
# Debian / Ubuntu
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev libjavascriptcoregtk-4.1-dev
# Fedora
sudo dnf install webkit2gtk4.1-devel gtk3-devel libsoup3-devel javascriptcoregtk4.1-devel
# Arch
sudo pacman -S webkit2gtk-4.1 gtk3 libsoup3
```

Then build all three bundles (AppImage, RPM, DEB) and copy them to `dist/`:

```sh
./scripts/build-linux.sh
```

The script merges `src-tauri/tauri.linux.conf.json` automatically and bundles no Windows `ffmpeg.exe`.
See the **Build → Linux desktop** section in [README.md](README.md) for details about the first-build
downloads and the `LDAI_RUNTIME_FILE` override.

## Troubleshooting

* **`ffmpeg` not found / conversions fail:** install `ffmpeg` so it is on `PATH`. If it is in a custom
  location, set `RECPRO_FFMPEG=/path/to/ffmpeg` before launching:
  ```sh
  RECPRO_FFMPEG=/path/to/ffmpeg ~/.local/bin/recorder-pro
  ```
  The per-user wrapper detects `ffmpeg` on `PATH` automatically.
* **AppImage does not start (FUSE error):** use `--appimage-extract-and-run` (Option B) or the per-user
  installer (Option A).
* **Scripts are not executable after downloading a ZIP:** run `chmod +x scripts/*.sh`.
* **x86_64 only:** the Linux packages are x86_64. On other architectures, build from source on that
  machine (requires the Rust target and Tauri/WebKitGTK libraries for that architecture).
* **Audio:** Linux audio capture/playback uses ALSA through `cpal`. Make sure your sound server exposes
  ALSA devices; no Linux audio hardware test was performed in the build environment.

## SHA-256 checksums (Linux packages)

After running `./scripts/build-linux.sh`, record the checksums of the three files in `dist/`:

```sh
sha256sum dist/RecorderPro-1.1.0-x86_64.AppImage dist/RecorderPro-1.1.0-x86_64.rpm dist/RecorderPro-1.1.0-amd64.deb
```
