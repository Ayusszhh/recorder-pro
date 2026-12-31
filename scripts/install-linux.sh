#!/bin/sh
# Per-user Recorder Pro installer for any Linux distro (no root required).
# Extracts the AppImage under $PREFIX/lib/recorder-pro (default ~/.local)
# and adds a launcher, desktop entry and icon.
# Usage: scripts/install-linux.sh [--uninstall] [path/to/RecorderPro.AppImage]
set -eu

prefix=${PREFIX:-"$HOME/.local"}
bin_dir="$prefix/bin"
lib_dir="$prefix/lib/recorder-pro"
wrapper="$bin_dir/recorder-pro"
desktop="$prefix/share/applications/recorder-pro.desktop"
icon="$prefix/share/icons/hicolor/1024x1024/apps/recorder-pro.png"

if [ "${1:-}" = "--uninstall" ]; then
  rm -f "$wrapper" "$desktop" "$icon"
  rm -rf "$lib_dir"
  rmdir "$prefix/share/icons/hicolor/1024x1024/apps" \
    "$prefix/share/icons/hicolor/1024x1024" \
    "$prefix/share/applications" \
    "$bin_dir" 2>/dev/null || true
  echo "Recorder Pro uninstalled from $prefix."
  exit 0
fi

if [ "$#" -gt 1 ]; then
  echo "usage: $0 [--uninstall] [path/to/RecorderPro.AppImage]" >&2
  exit 2
fi

root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
if [ "$#" -eq 1 ]; then
  appimage=$1
else
  appimage=$(ls -1t "$root"/dist/RecorderPro-*-x86_64.AppImage 2>/dev/null | head -n 1 || true)
  if [ -z "$appimage" ]; then
    echo "error: no AppImage in dist/; run scripts/build-linux.sh first." >&2
    exit 1
  fi
fi
if [ ! -f "$appimage" ]; then
  echo "error: AppImage not found: $appimage" >&2
  exit 1
fi
if [ "$(uname -m)" != "x86_64" ]; then
  echo "error: this AppImage installer is for x86_64 Linux." >&2
  exit 1
fi

appimage=$(CDPATH= cd -- "$(dirname -- "$appimage")" && pwd)/$(basename -- "$appimage")
chmod +x "$appimage"

rm -rf "$lib_dir"
mkdir -p "$lib_dir" "$bin_dir" "$prefix/share/applications" "$prefix/share/icons/hicolor/1024x1024/apps"
(
  cd "$lib_dir"
  "$appimage" --appimage-extract >/dev/null
  rm -rf app
  mv squashfs-root app
)

cat > "$wrapper" <<'EOF'
#!/bin/sh
set -eu
prefix=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
if [ -z "${RECPRO_FFMPEG:-}" ] && command -v ffmpeg >/dev/null 2>&1; then
  RECPRO_FFMPEG=$(command -v ffmpeg)
  export RECPRO_FFMPEG
fi
exec "$prefix/lib/recorder-pro/app/AppRun" "$@"
EOF
chmod 755 "$wrapper"

cp -f "$lib_dir/app/Recorder Pro.png" "$icon"

cat > "$desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Recorder Pro
Comment=Offline field recorder and waveform editor
Exec="$wrapper" %U
Icon=recorder-pro
Terminal=false
Categories=AudioVideo;Audio;Utility;
StartupWMClass=recpro
EOF

echo "Installed Recorder Pro to $prefix."
echo "Run: $wrapper"
