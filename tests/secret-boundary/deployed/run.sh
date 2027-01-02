#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(git rev-parse --show-toplevel)"
root="$PWD/tests/secret-boundary/deployed"
node "$root/audit.mjs" --controls
[[ ${RUNNER_ENVIRONMENT:-} == github-hosted && ${GITHUB_REPOSITORY:-} == eddacraft/edda-web ]]
tmp=$(mktemp -d)
edge="zjs-edge-${GITHUB_RUN_ID}"
sink="zjs-otel-${GITHUB_RUN_ID}"
stop() {
  docker stop -t 10 "$edge" >/dev/null 2>&1 || true
  if [[ -n ${receiver:-} ]]; then
    kill "$receiver" 2>/dev/null || true
    wait "$receiver" || true
    receiver=''
  fi
  docker stop -t 10 "$sink" >/dev/null 2>&1 || true
}
cleanup() {
  stop
  docker rm -f "$edge" "$sink" >/dev/null 2>&1 || true
  chmod -R u+w "$tmp"
  rm -rf "$tmp"
  if ! remaining=$(docker ps -a --format '{{.Names}}') ||
     grep -Fxq -e "$edge" -e "$sink" <<< "$remaining" || [[ -e $tmp ]]; then echo "ZJ-11 teardown failed"; exit 1; fi
  echo "ZJ-11 tunnel and collector removed, temporary files deleted"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
revision=$(git rev-parse HEAD)
cli="$PWD/target/edda-web"
go version
CGO_ENABLED=0 go build -trimpath -o "$tmp/receiver" "$root/receiver.go"
digest=$(sha256sum "$tmp/receiver" | cut -d' ' -f1)
echo "ZJ-11 revision=$revision receiver=$digest"
"$cli" secret-release-report "$root/../site" "$revision" "$digest" > "$tmp/approval"
tar -C "$root/.." -czf "$tmp/profile.tgz" site
cd "$tmp"
tar -xzf profile.tgz
chmod -R a-w site
cat >host <<HOST
edda-host-v1
revision=$revision
GET /sign-in
POST /submit
adapter=native
receiver_sha256=$digest
csp_blake3=5abce34b861deef9d1f0247ecabbabccff4128bfb9ecca755a7fb611ee47b58a
cache=no-store
HOST
"$cli" verify-secret-release "$tmp/site" "$revision" "$digest" "$tmp/approval" "$tmp/host"
mkdir out
cp "$root/collector.yaml" collector.yaml
docker run -d --name "$sink" --network host --user "$(id -u):$(id -g)" \
  -v "$tmp/out:/out" -v "$tmp/collector.yaml:/config.yaml:ro" \
  otel/opentelemetry-collector-contrib:0.139.0@sha256:faf125d656fa47cea568b2f3b4494efd2525083bc75c1e96038bc23f05cd68fd --config=/config.yaml
docker run -d --name "$edge" --network host cloudflare/cloudflared:2025.11.1@sha256:89ee50efb1e9cb2ae30281a8a404fed95eb8f02f0a972617526f8c5b417acae2 \
  tunnel --no-autoupdate --protocol http2 --url http://127.0.0.1:18419
for attempt in {1..45}; do
  docker logs "$edge" >out/tunnel.log 2>&1
  host=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' out/tunnel.log | head -1 || true)
  if [[ -n "$host" ]] && grep -q 'Registered tunnel connection' out/tunnel.log; then break; fi
  sleep 1
done
if [[ -z "$host" ]] || ! grep -q 'Registered tunnel connection' out/tunnel.log; then
  echo "ZJ-11 unavailable tunnel"
  grep -oEi '429|403|5[0-9]{2} (Bad Gateway|Service Unavailable)|timeout|connection refused|failed to request quick tunnel|no such host' out/tunnel.log | sort -u || true
  exit 1
fi
host=${host#https://}
echo "ZJ-11 dedicated hostname digest $(printf %s "$host" | sha256sum)"
[[ $(docker inspect -f '{{.State.Running}}' "$sink") == true ]]
{ echo "$host"; openssl rand -hex 32; openssl rand -hex 24; openssl rand -hex 24; } >input
echo "$digest  receiver" | sha256sum -c -
./receiver <input >out/access.log 2>out/receiver.log &
receiver=$!
timeout 180 node "$root/exercise.mjs" "$host"
stop
[[ $(docker inspect -f '{{.State.Running}}' "$edge") == false ]]
docker logs "$edge" >out/tunnel.log 2>&1
docker logs "$sink" >out/collector.log 2>&1
[[ $(docker inspect -f '{{.State.ExitCode}}' "$sink") == 0 ]]
# No write access to evidence for the observer. Pass the ledger via stdin.
cp "$root/audit.mjs" audit.mjs
chmod 711 "$tmp"
chmod 555 out
chmod 444 out/* audit.mjs
sudo -u nobody "$(command -v node)" "$tmp/audit.mjs" "$tmp/out" <ledger
