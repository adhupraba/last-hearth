#!/usr/bin/env bash
# Build the browser client wasm into web/last-hearth.wasm.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$HOME/.blood/bin:$PATH"
cd "$ROOT/game"
blood build lh.client.web_entry --target wasm32-unknown-unknown --emit cdylib -o ../web/last-hearth.wasm
ls -la "$ROOT/web/last-hearth.wasm"
echo "gzip: $(gzip -9 -c "$ROOT/web/last-hearth.wasm" | wc -c) bytes"
