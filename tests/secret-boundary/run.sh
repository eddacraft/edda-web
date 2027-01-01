#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/../.."
export BLOOD_BIN="${BLOOD_BIN:-blood}"
"$BLOOD_BIN" --version
node tests/secret-boundary/private.mjs &
wasm=$!
node tests/secret-boundary/buffer.mjs &
buffer=$!
python3 tests/secret-boundary/route.py &
route=$!
"$BLOOD_BIN" test cli/edda_web -k "secret probe" --engine native --offline &
verify=$!
status=0
for pid in "$wasm" "$route" "$verify" "$buffer"; do
  wait "$pid" || status=1
done
exit "$status"
