#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(git rev-parse --show-toplevel)"
root="$PWD/tests/secret-boundary/https"
node "$root/audit.test.mjs"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
revision=$(git rev-parse HEAD)
cli="$PWD/target/edda-web"
"${BLOOD_BIN:-blood}" build -o "$cli"
go version
nginx -v
CGO_ENABLED=0 go build -trimpath -o "$tmp/receiver" "$root/receiver.go"
digest=$(sha256sum "$tmp/receiver" | cut -d' ' -f1)
echo "ZJ-10 revision=$revision receiver=$digest"
"$cli" secret-release-report "$root/../site" "$revision" "$digest" > "$tmp/approval"
tar -C "$root/.." -czf "$tmp/profile.tgz" site
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}"
export HOME="$tmp/home"
mkdir -p "$HOME/.pki/nssdb" "$HOME/.local/share/pki/nssdb"
cd "$tmp"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=ZJS ephemeral root' \
  -addext 'basicConstraints=critical,CA:TRUE' -keyout root.key -out ca.pem 2>/dev/null
for kind in valid wrong; do
  san=DNS:wrong.invalid
  if [[ $kind == valid ]]; then san=IP:127.0.0.1,DNS:receiver.test; fi
  openssl req -newkey rsa:2048 -nodes -subj "/CN=$kind.test" -keyout "$kind.key" -out leaf.csr 2>/dev/null
  printf 'subjectAltName=%s\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' "$san" > extensions
  openssl x509 -req -in leaf.csr -CA ca.pem -CAkey root.key -CAcreateserial -days 1 \
    -extfile extensions -out "$kind.pem"
done
rm root.key
openssl verify -CAfile ca.pem -verify_ip 127.0.0.1 valid.pem
openssl verify -CAfile ca.pem -verify_hostname wrong.invalid wrong.pem
for db in "$HOME/.pki/nssdb" "$HOME/.local/share/pki/nssdb" ff1 ff2 ff3 ff4; do
  mkdir -p "$db"
  certutil -N --empty-password -d "sql:$db"
  certutil -A -d "sql:$db" -n ZJS -t 'C,,' -i ca.pem
done
for engine in chromium firefox webkit; do
  mkdir "$engine"
  tar -xzf profile.tgz -C "$engine"
  cp valid.pem "$engine/cert.pem"
  cp valid.key "$engine/key.pem"
done
# The WebKit network process uses the GLib TLS database. Restrict system
# trust changes to a fresh GitHub-hosted VM and remove before continuing.
[[ ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
anchor="/usr/local/share/ca-certificates/zjs-${tmp##*/}.crt"
trap 'sudo rm -f "$anchor"; sudo update-ca-certificates >/dev/null; rm -rf "$tmp"' EXIT
sudo install -m644 ca.pem "$anchor"
sudo update-ca-certificates >/dev/null
cd - >/dev/null
timeout 180 node "$root/matrix.mjs" "$tmp" "$revision" "$digest" "$cli" stage
