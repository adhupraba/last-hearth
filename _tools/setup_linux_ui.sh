#!/usr/bin/env bash
# Linux native UI toolchain for LAST HEARTH (Blood `ui` window backend).
#
#   bash _tools/setup_linux_ui.sh
#
# Needs: clang >= 19, a Vulkan driver (mesa-vulkan-drivers / lavapipe), dev headers for
# Wayland, XCB, xkbcommon, FreeType, HarfBuzz, Fontconfig, libpng and libpulse-simple, and
# wgpu-native v29 in /usr/local. Native world rendering links libpng; native audio links
# libpulse-simple (PulseAudio / pipewire-pulse).
# Installs only the wgpu-native prebuilt (into /usr/local, uses sudo); prints the apt command for
# missing dev packages.
set -uo pipefail
WGPU_VER="${WGPU_VER:-v29.0.1.1}"
WGPU_ZIP="wgpu-linux-x86_64-release.zip"
WGPU_URL="https://github.com/gfx-rs/wgpu-native/releases/download/${WGPU_VER}/${WGPU_ZIP}"
ARGV="$*"

missing_pkgs=()
for p in wayland-client xkbcommon xkbcommon-x11 xcb xcb-xkb x11 x11-xcb freetype2 harfbuzz fontconfig vulkan libpng libpulse-simple; do
  pkg-config --exists "$p" 2>/dev/null || missing_pkgs+=("$p")
done
if [ "${#missing_pkgs[@]}" -gt 0 ]; then
  echo "missing pkg-config packages: ${missing_pkgs[*]}"
  echo "install: sudo apt-get install -y libxkbcommon-dev libxkbcommon-x11-dev libxcb-xkb-dev libx11-xcb-dev"
  echo "         (+ libwayland-dev libxcb1-dev libfreetype-dev libharfbuzz-dev libfontconfig-dev libvulkan-dev libpng-dev libpulse-dev if listed above)"
  exit 1
fi
echo "pkg-config: Wayland/XCB/xkbcommon/FreeType/HarfBuzz/Fontconfig/Vulkan headers present"

if [ -f /usr/local/lib/libwgpu_native.so ] && [ -f /usr/local/include/webgpu/wgpu.h ]; then
  echo "wgpu-native already in /usr/local"
  exit 0
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
echo "downloading $WGPU_URL"
curl -fsSL "$WGPU_URL" -o "$tmp/$WGPU_ZIP" || { echo "download failed"; exit 1; }
( cd "$tmp" && unzip -q "$WGPU_ZIP" )
if [ -w /usr/local/lib ]; then SUDO=""; else SUDO="sudo"; fi
$SUDO mkdir -p /usr/local/include/webgpu /usr/local/lib
$SUDO cp -r "$tmp/wgpu-native/include/webgpu/." /usr/local/include/webgpu/
$SUDO cp "$tmp/wgpu-native/lib/libwgpu_native.so" /usr/local/lib/
$SUDO cp "$tmp/wgpu-native/lib/libwgpu_native.a" /usr/local/lib/ 2>/dev/null || true
$SUDO ldconfig
echo "wgpu-native $WGPU_VER installed into /usr/local (libwgpu_native.so + include/webgpu)"
