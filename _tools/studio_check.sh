#!/usr/bin/env bash
# Studio-wide checks: doc links + Blood workspace check/test (when the workspace exists).
set -uo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.blood/bin:$PATH"
fail=0

echo "== docs links =="
python3 -I _tools/links.py || fail=1

if [ -f game/workspace.blood ]; then
  echo "== blood check =="
  (cd game && blood check 2>&1 | tail -25) || fail=1
  echo "== blood test =="
  (cd game && blood test 2>&1 | tail -30) || fail=1
else
  echo "== blood workspace not created yet =="
fi

if [ "$fail" -eq 0 ]; then echo "STUDIO CHECK: PASS"; else echo "STUDIO CHECK: FAIL"; fi
exit "$fail"
