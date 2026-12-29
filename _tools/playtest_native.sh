#!/usr/bin/env bash
# Native-client smoke playtest for LAST HEARTH under Xvfb (no display/compositor required).
#
#   bash _tools/playtest_native.sh [--shots DIR]
#
# Builds build/last-hearth if missing, drives it with synthetic X11 pointer/key events
# (Title -> Story -> Create -> Campaign -> Enter Night -> Briefing -> Start Night -> R night)
# and captures screenshots from the Xvfb framebuffer with ffmpeg. Skips cleanly when the native
# window backend / Xvfb / ffmpeg are not available.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SHOTS="$ROOT/05_playtest/output/screenshots/native"
if [ "${1:-}" = "--shots" ] && [ -n "${2:-}" ]; then SHOTS="$2"; fi
BIN="$ROOT/build/last-hearth"
export PATH="$HOME/.blood/bin:$PATH"

if ! command -v Xvfb >/dev/null 2>&1 || ! command -v ffmpeg >/dev/null 2>&1 || ! command -v clang >/dev/null 2>&1; then
  echo "SKIP native playtest: needs Xvfb, ffmpeg and clang"
  exit 0
fi
if [ ! -f /usr/local/lib/libwgpu_native.so ] || ! pkg-config --exists xkbcommon 2>/dev/null; then
  echo "SKIP native playtest: native window backend not available (run _tools/setup_linux_ui.sh)"
  exit 0
fi
if [ ! -x "$BIN" ]; then
  ( cd "$ROOT/game" && blood build lh.client.main -o "$BIN" ) || { echo "native build failed"; exit 1; }
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$SHOTS"

cat > "$TMP/xsend.c" <<'C'
#include <X11/Xlib.h>
#include <X11/keysym.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
static Display *d;
static Window find_win(Window w) {
    Window root, parent, *kids = NULL; unsigned int n = 0;
    if (!XQueryTree(d, w, &root, &parent, &kids, &n)) return 0;
    for (unsigned int i = 0; i < n; i++) {
        XWindowAttributes a;
        if (XGetWindowAttributes(d, kids[i], &a) && a.map_state == IsViewable && a.width > 400 && a.height > 300) return kids[i];
    }
    for (unsigned int i = 0; i < n; i++) { Window r = find_win(kids[i]); if (r) return r; }
    return 0;
}
static void click_at(int x, int y) {
    Window win = find_win(DefaultRootWindow(d));
    if (!win) return;
    XWarpPointer(d, None, win, 0, 0, 0, 0, x, y); XFlush(d); usleep(60000);
    XEvent ev; memset(&ev, 0, sizeof(ev));
    ev.xbutton.type = ButtonPress; ev.xbutton.display = d; ev.xbutton.window = win; ev.xbutton.root = DefaultRootWindow(d);
    ev.xbutton.time = CurrentTime; ev.xbutton.x = x; ev.xbutton.y = y; ev.xbutton.x_root = x; ev.xbutton.y_root = y;
    ev.xbutton.button = Button1; ev.xbutton.same_screen = True;
    XSendEvent(d, win, True, ButtonPressMask, &ev); XFlush(d); usleep(50000);
    ev.xbutton.type = ButtonRelease; XSendEvent(d, win, True, ButtonReleaseMask, &ev); XFlush(d); usleep(90000);
}
static void key_press(KeySym ks) {
    Window win = find_win(DefaultRootWindow(d));
    if (!win) return;
    XKeyEvent ke; memset(&ke, 0, sizeof(ke));
    ke.display = d; ke.window = win; ke.root = DefaultRootWindow(d); ke.time = CurrentTime; ke.same_screen = True;
    ke.keycode = XKeysymToKeycode(d, ks);
    ke.type = KeyPress; XSendEvent(d, win, True, KeyPressMask, (XEvent*)&ke); XFlush(d); usleep(60000);
    ke.type = KeyRelease; XSendEvent(d, win, True, KeyReleaseMask, (XEvent*)&ke); XFlush(d); usleep(90000);
}
int main(int argc, char **argv) {
    d = XOpenDisplay(NULL);
    if (!d) return 1;
    for (int i = 1; i < argc; i++) {
        if (!strcmp(argv[i], "click") && i + 2 < argc) { click_at(atoi(argv[i+1]), atoi(argv[i+2])); i += 2; }
        else if (!strcmp(argv[i], "key") && i + 1 < argc) { key_press(XStringToKeysym(argv[i+1])); i++; }
    }
    XCloseDisplay(d); return 0;
}
C
clang -O2 "$TMP/xsend.c" -o "$TMP/xsend" -lX11 || { echo "xsend build failed"; exit 1; }

DISP=":97"
for d in 97 98 99 95 94; do [ -e "/tmp/.X11-unix/X$d" ] || { DISP=":$d"; break; }; done
Xvfb "$DISP" -screen 0 1280x720x24 > "$TMP/xvfb.log" 2>&1 &
XVFB_PID=$!
sleep 1
DISPLAY="$DISP" WAYLAND_DISPLAY= XDG_RUNTIME_DIR=/run/user/$(id -u) "$BIN" > "$TMP/app.log" 2>&1 &
APP_PID=$!
cleanup() { kill "$APP_PID" "$XVFB_PID" 2>/dev/null; wait "$APP_PID" 2>/dev/null; wait "$XVFB_PID" 2>/dev/null; }
trap 'cleanup; rm -rf "$TMP"' EXIT
sleep 3
if ! kill -0 "$APP_PID" 2>/dev/null; then echo "FAIL native app exited early:"; cat "$TMP/app.log"; exit 1; fi

snap() { ffmpeg -y -loglevel error -f x11grab -video_size 1280x720 -i "$DISP.0" -frames:v 1 "$SHOTS/$1.png" || return 1; }
send() { DISPLAY="$DISP" "$TMP/xsend" "$@"; }

snap 01-title
send click 93 208; sleep 0.8; snap 02-create
send click 840 556; sleep 0.9; snap 03-campaign
send click 1170 282; sleep 0.9; snap 04-briefing
send click 683 524; sleep 1.8; snap 05-game-day
send key r; sleep 2.5; snap 06-night

# Verify the screens differ (title vs night) so a frozen/unrendered window fails the check.
python3 - "$SHOTS/01-title.png" "$SHOTS/03-campaign.png" "$SHOTS/05-game-day.png" "$SHOTS/06-night.png" <<'PY'
import sys
try:
    from PIL import Image, ImageChops
except Exception as e:
    print("PIL unavailable, skipping diff check:", e); sys.exit(0)
a = Image.open(sys.argv[1]).convert('RGB')
b = Image.open(sys.argv[2]).convert('RGB')
c = Image.open(sys.argv[3]).convert('RGB')
n = Image.open(sys.argv[4]).convert('RGB')
def diff(x, y): return sum(1 for px in ImageChops.difference(x, y).convert('L').getdata() if px > 12)
d1, d2, d3 = diff(a, b), diff(b, c), diff(c, n)
print(f"NATIVE diff title/campaign={d1} campaign/day={d2} day/night={d3}")
if d1 < 2000 or d2 < 2000 or d3 < 500:
    print("FAIL native screens did not change as expected"); sys.exit(1)
PY
rc=$?
if [ $rc -ne 0 ]; then echo "FAIL native playtest"; cat "$TMP/app.log" | head -5; exit 1; fi
echo "PASS native playtest: 6 screenshots in $SHOTS"
