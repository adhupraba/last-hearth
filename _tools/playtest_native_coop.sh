#!/usr/bin/env bash
# Native co-op smoke playtest: native Linux client speaks HTTP to the real crew server
# (create crew -> curl peer joins + readies -> host starts night -> Tess readies -> night wave).
# The peer is driven by small HTTP sync frames so only one native window is needed.
#
#   bash _tools/playtest_native_coop.sh
#
# Skips cleanly when the native window backend / Xvfb / ffmpeg are unavailable.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SHOTS="$ROOT/05_playtest/output/screenshots/native"
BIN="$ROOT/build/last-hearth"
SERVER="$ROOT/build/last-hearth-server"
export PATH="$HOME/.blood/bin:$PATH"

if ! command -v Xvfb >/dev/null 2>&1 || ! command -v ffmpeg >/dev/null 2>&1 || ! command -v clang >/dev/null 2>&1; then
  echo "SKIP native coop playtest: needs Xvfb, ffmpeg and clang"
  exit 0
fi
if [ ! -f /usr/local/lib/libwgpu_native.so ] || ! pkg-config --exists xkbcommon 2>/dev/null; then
  echo "SKIP native coop playtest: native window backend not available (run _tools/setup_linux_ui.sh)"
  exit 0
fi
if [ ! -x "$SERVER" ]; then
  ( cd "$ROOT/game" && blood build lh.server.main -o "$SERVER" ) || { echo "server build failed"; exit 1; }
fi
if [ ! -x "$BIN" ]; then
  ( cd "$ROOT/game" && blood build lh.client.main -o "$BIN" ) || { echo "native build failed"; exit 1; }
fi

TMP="$(mktemp -d)"
PORT="$(python3 - <<'PY'
import socket
s = socket.socket(); s.bind(('127.0.0.1', 0)); print(s.getsockname()[1]); s.close()
PY
)"
mkdir -p "$SHOTS" "$TMP/data"
cp "$ROOT/_tools/native_xsend.c" "$TMP/xsend.c"
clang -O2 "$TMP/xsend.c" -o "$TMP/xsend" -lX11 || { echo "xsend build failed"; rm -rf "$TMP"; exit 1; }

DISP=":98"
for d in 98 99 95 94 93; do [ -e "/tmp/.X11-unix/X$d" ] || { DISP=":$d"; break; }; done
Xvfb "$DISP" -screen 0 1280x720x24 > "$TMP/xvfb.log" 2>&1 &
XVFB_PID=$!
PORT="$PORT" WEB_DIR="$ROOT/web" ASSET_DIR="$ROOT/game/assets" DATA_DIR="$TMP/data" "$SERVER" > "$TMP/server.log" 2>&1 &
SERVER_PID=$!
sleep 1
DISPLAY="$DISP" WAYLAND_DISPLAY= XDG_RUNTIME_DIR="/run/user/$(id -u)" XDG_DATA_HOME="$TMP/home" \
  LH_SERVER_URL="http://127.0.0.1:$PORT" LH_AUDIO_DIR="$ROOT/game/assets/audio" LH_NATIVE_ASSET_DIR="$ROOT/game/assets/native" \
  "$BIN" > "$TMP/app.log" 2>&1 &
APP_PID=$!
cleanup() { kill "$APP_PID" "$SERVER_PID" "$XVFB_PID" 2>/dev/null; wait "$APP_PID" 2>/dev/null; wait "$SERVER_PID" 2>/dev/null; wait "$XVFB_PID" 2>/dev/null; rm -rf "$TMP"; }
trap cleanup EXIT
sleep 3
if ! kill -0 "$APP_PID" 2>/dev/null; then echo "FAIL native app exited early:"; cat "$TMP/app.log"; exit 1; fi
if ! kill -0 "$SERVER_PID" 2>/dev/null; then echo "FAIL server exited early:"; cat "$TMP/server.log"; exit 1; fi

snap() { ffmpeg -y -loglevel error -f x11grab -video_size 1280x720 -i "$DISP.0" -frames:v 1 "$SHOTS/$1.png" || return 1; }
send() { DISPLAY="$DISP" "$TMP/xsend" "$@"; }

snap coop-01-title
send click 93 263; sleep 0.9; snap coop-02-lobby
send click 928 362; sleep 1.6
CODE="$(ls "$TMP/data/crews" 2>/dev/null | sed 's/\.json$//' | head -1)"
if [ -z "$CODE" ]; then echo "FAIL native crew create did not reach the server"; cat "$TMP/app.log" | head -5; exit 1; fi
echo "native crew created: $CODE"

# Second crew member via the public HTTP API (same shape the browser client posts).
curl -fsS -X POST "http://127.0.0.1:$PORT/api/action" -H 'content-type: application/json' \
  -d "{\"action\":\"join\",\"code\":\"$CODE\",\"name\":\"Tess\"}" > "$TMP/join.json" || { echo "FAIL join"; exit 1; }
TESS_TOKEN="$(python3 -c "import json;print(json.load(open('$TMP/join.json'))['token'])")"
curl -fsS -X POST "http://127.0.0.1:$PORT/api/action" -H 'content-type: application/json' \
  -d "{\"action\":\"ready\",\"code\":\"$CODE\",\"member\":1,\"token\":\"$TESS_TOKEN\",\"on\":true}" > /dev/null || { echo "FAIL ready"; exit 1; }
sleep 1.4
snap coop-03-crew
members="$(python3 -c "import json;print(len(json.load(open('$TMP/data/crews/$CODE.json')).get('members',[])))" 2>/dev/null || echo 0)"
if [ "$members" -lt 2 ]; then echo "FAIL crew file missing Tess member ($members)"; exit 1; fi

# host readies + starts the night
send click 485 493; sleep 0.7
send click 950 493; sleep 2.2
snap coop-04-game
# host presses R (ready for dusk); Tess sends a ready sync frame a few times so the room steps the night
send key r; sleep 0.2
python3 - "$CODE" "$TESS_TOKEN" "$PORT" "$TMP" <<'PY'
import struct, sys, time, urllib.request
code = sys.argv[1].encode(); token = int(sys.argv[2], 16); port = int(sys.argv[3]); tmp = sys.argv[4]
def pkt(ready):
    b = struct.pack('<HBB', 0x4C48, 1, 0) + code.ljust(4, b'A')
    b += bytes([1, 1 if ready else 0, 0, 255]) + struct.pack('<Q', token) + struct.pack('<IIII', 0, 0, 0, 0)
    return b
state = '{"phase":"?"}'
end = time.time() + 3.0
while time.time() < end:
    req = urllib.request.Request(f'http://127.0.0.1:{port}/api/sync', data=pkt(True), headers={'content-type': 'application/octet-stream'})
    try:
        data = urllib.request.urlopen(req, timeout=2).read()
        open(f'{tmp}/last_sync_len.txt', 'w').write(str(len(data)))
    except Exception as e:
        print('sync error', e)
    time.sleep(1/30)
PY
sleep 0.6
snap coop-05-night

python3 - "$SHOTS" <<'PY'
import sys
from PIL import Image, ImageChops
S = sys.argv[1]
def load(n): return Image.open(f'{S}/{n}.png').convert('RGB')
def diff(a, b):
    return sum(1 for px in ImageChops.difference(a, b).convert('L').getdata() if px > 12)
t, l, c, g, n = load('coop-01-title'), load('coop-02-lobby'), load('coop-03-crew'), load('coop-04-game'), load('coop-05-night')
d_tl, d_lc, d_cg, d_gn = diff(t, l), diff(l, c), diff(c, g), diff(g, n)
print(f"NATIVE COOP diff title/lobby={d_tl} lobby/crew={d_lc} crew/game={d_cg} day/night={d_gn}")
if d_tl < 2000 or d_lc < 50 or d_cg < 2000 or d_gn < 2000:
    print("FAIL native coop screens did not change as expected"); sys.exit(1)
PY
rc=$?
if [ $rc -ne 0 ]; then echo "FAIL native coop playtest"; tail -5 "$TMP/app.log"; exit 1; fi
echo "PASS native coop playtest: 5 screenshots in $SHOTS (crew $CODE, port $PORT)"
