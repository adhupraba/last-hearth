#!/usr/bin/env bash
# Local CI matrix for LAST HEARTH. Run from the repo root on `main`.
#   bash _tools/ci_local.sh [--quick]
# Logs everything to 05_playtest/output/verify.log and prints a pass/fail table.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
export PATH="$HOME/.blood/bin:$PATH"
LOG="$ROOT/05_playtest/output/verify.log"
mkdir -p "$ROOT/05_playtest/output" "$ROOT/build"
: > "$LOG"
FAILS=0
QUICK=0
[ "${1:-}" = "--quick" ] && QUICK=1

step() {
  local name="$1"; shift
  echo "" | tee -a "$LOG"
  echo "=== $name ===" | tee -a "$LOG"
  if "$@" >>"$LOG" 2>&1; then
    echo "PASS  $name"
  else
    echo "FAIL  $name"
    FAILS=$((FAILS+1))
  fi
}

step "docs links" python3 -I _tools/links.py
step "blood check" bash -c 'cd game && blood check'
step "blood test" bash -c 'cd game && blood test'
step "build web wasm" bash _tools/build_web.sh
step "build native client" bash -c 'cd game && blood build lh.client.main -o ../build/last-hearth'
step "native window smoke" bash _tools/playtest_native.sh
if [ -f game/server/main.blood ] && ! grep -q "placeholder" game/server/main.blood; then
  step "build server" bash -c 'cd game && blood build lh.server.main -o ../build/last-hearth-server'
fi
if [ -x build/last-hearth-server ]; then
  step "native coop smoke" bash _tools/playtest_native_coop.sh
fi
step "browser smoke" node _tools/playtest_web.mjs --flow smoke --shots /tmp/lh-ci/smoke
if [ "$QUICK" -eq 0 ]; then
  for flow in title save codex fail night1 boss boss8 rail quarantine physics endless; do
    step "browser flow $flow" node _tools/playtest_web.mjs --flow "$flow" --shots "/tmp/lh-ci/$flow"
  done
  if [ -f _tools/playtest_coop.mjs ] && [ -x build/last-hearth-server ]; then
    step "browser flow coop" node _tools/playtest_coop.mjs --shots /tmp/lh-ci/coop
  fi
fi

echo ""
if [ "$FAILS" -eq 0 ]; then
  echo "CI: PASS (full log: $LOG)"
else
  echo "CI: $FAILS step(s) failed (full log: $LOG)"
fi
exit "$FAILS"
