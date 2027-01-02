#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(git rev-parse --show-toplevel)"
root="$PWD/tests/secret-boundary/https"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
revision=$(git rev-parse HEAD)
cli="$PWD/target/edda-web"
"${BLOOD_BIN:-blood}" build -o "$cli"
go version
CGO_ENABLED=0 go build -trimpath -o "$tmp/receiver" "$root/receiver.go"
digest=$(sha256sum "$tmp/receiver" | cut -d' ' -f1)
echo "ZJ-08 revision=$revision receiver=$digest"
"$cli" secret-release-report "$root/../site" "$revision" "$digest" > "$tmp/approval"
# Serve the actual starter. Preserve the independent approved reference above.
"$cli" new "$tmp/login" --credentials
(cd "$tmp/login" && "$cli" build && "$cli" verify)
mv "$tmp/login/dist" "$tmp/site"
diff -r --no-dereference "$root/../site" "$tmp/site"
tar -C "$tmp" -czf "$tmp/profile.tgz" site
for engine in chromium firefox webkit; do
  mkdir "$tmp/$engine"
  tar -xzf "$tmp/profile.tgz" -C "$tmp/$engine"
  openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=127.0.0.1' \
    -addext 'subjectAltName=IP:127.0.0.1' -keyout "$tmp/$engine/key.pem" \
    -out "$tmp/$engine/cert.pem" 2>/dev/null
done
timeout 180 node "$root/matrix.mjs" "$tmp" "$revision" "$digest" "$cli"
