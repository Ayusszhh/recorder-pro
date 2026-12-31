#!/bin/sh
# Build Recorder Pro Linux bundles from source (deb, rpm, AppImage) and copy them to dist/.
set -eu

cd "$(dirname -- "$0")/.."

if [ "$(uname -s)" != "Linux" ] || [ "$(uname -m)" != "x86_64" ]; then
  echo "error: this script builds the x86_64 Linux bundles; run it on x86_64 Linux." >&2
  exit 1
fi

missing=
for cmd in node npm cargo rustc pkg-config ffmpeg; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    missing="$missing $cmd"
  fi
done
if [ -n "$missing" ]; then
  echo "error: missing required commands:$missing" >&2
  echo "Install Rust (rustup), Node.js 20+, a C compiler, pkg-config, ffmpeg and the WebKitGTK 4.1 dev libraries." >&2
  exit 1
fi

for lib in webkit2gtk-4.1 gtk+-3.0 libsoup-3.0 javascriptcoregtk-4.1; do
  if ! pkg-config --exists "$lib"; then
    echo "error: missing pkg-config module '$lib'." >&2
    echo "Debian/Ubuntu: sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev libjavascriptcoregtk-4.1-dev" >&2
    echo "Fedora:        sudo dnf install webkit2gtk4.1-devel gtk3-devel libsoup3-devel javascriptcoregtk4.1-devel" >&2
    echo "Arch:          sudo pacman -S webkit2gtk-4.1 gtk3 libsoup3" >&2
    exit 1
  fi
done

if [ ! -d node_modules ] || ! ./node_modules/.bin/tauri --version >/dev/null 2>&1; then
  npm install --no-audit --no-fund
fi

# appimagetool downloads its runtime from GitHub on every build; reuse the runtime
# already embedded in Tauri's cached linuxdeploy AppImage when one is available.
runtime_dir=
cleanup() { [ -z "$runtime_dir" ] || rm -rf "$runtime_dir"; }
trap cleanup 0
if [ -z "${LDAI_RUNTIME_FILE:-}" ]; then
  cached_ld=$(ls -1 "$HOME/.cache/tauri"/linuxdeploy-*x86_64.AppImage 2>/dev/null | head -n 1 || true)
  if [ -n "$cached_ld" ]; then
    offset=$("$cached_ld" --appimage-offset 2>/dev/null || true)
    if [ -n "$offset" ]; then
      runtime_dir=$(mktemp -d)
      dd if="$cached_ld" of="$runtime_dir/runtime-x86_64" bs=1 count="$offset" status=none
      LDAI_RUNTIME_FILE="$runtime_dir/runtime-x86_64"
      export LDAI_RUNTIME_FILE
    fi
  fi
fi

./node_modules/.bin/tauri build --ci

version=$(node -p "require('./package.json').version")
bundle=src-tauri/target/release/bundle
mkdir -p dist

cp -f "$bundle/appimage/Recorder Pro_${version}_amd64.AppImage" "dist/RecorderPro-${version}-x86_64.AppImage"
cp -f "$bundle/rpm/Recorder Pro-${version}-1.x86_64.rpm" "dist/RecorderPro-${version}-x86_64.rpm"
cp -f "$bundle/deb/Recorder Pro_${version}_amd64.deb" "dist/RecorderPro-${version}-amd64.deb"

echo "Built Linux packages:"
ls -lh "dist/RecorderPro-${version}-x86_64.AppImage" "dist/RecorderPro-${version}-x86_64.rpm" "dist/RecorderPro-${version}-amd64.deb"
