#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
"${BLOOD_BIN:-blood}" build -o target/edda-web
python3 -I -B tests/secret-boundary/release_test.py target/edda-web "$(git rev-parse HEAD)"
