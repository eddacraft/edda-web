#!/usr/bin/env bash
# Exercise the opt-in verifier on an independent site. No live tokens or accounts.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
cli="$root/target/edda-web"
cd "$root"
node tests/build-fixture.mjs storage_consumer.root target/storage_consumer.wasm
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
"$cli" new portal
cd portal
sed -i '/edge_wasm_entry:/a\        access_paths: ["/portal", "/storage"],' runner/runner.blood
# A plain synchronous Blood handler observes only host-provided identity.
sed -i '/^pub fn handle_edge/,$d' site.blood
cat >>site.blood <<'BLOOD'
pub fn handle_edge(req: edda_edge.EdgeRequest) -> edda_edge.EdgeResponse {
    if req.header("cf-access-authenticated-user-email").is_some()
        || req.header("cf-access-jwt-assertion").is_some()
        || req.header("x-edda-access-subject").is_some()
        || req.header("x-edda-env-user").is_some()
        || req.header("cookie") != .Some("session=normal") {
        return edda_edge.EdgeResponse.text(500u16, "unexpected headers")
    }
    match req.access {
        .Some(identity) => edda_edge.EdgeResponse.json(200u16, std.json.encode(identity)),
        .None => edda_edge.EdgeResponse.text(200u16, "anonymous"),
    }
}
BLOOD
"$cli" build --target cloudflare >build.log || { cat build.log; exit 1; }
grep -qx 'run_worker_first = true' wrangler.toml
sha256sum dist/worker.mjs dist/edda_app.wasm
"$cli" verify >verify.log
if "$cli" build --target static --out-dir rejected >static.log 2>&1; then
    echo 'A static deployment cannot enforce Access' >&2
    exit 1
fi
grep -q 'Access-protected' static.log
test ! -e rejected/index.html
if timeout 90 "$cli" dev --port 39472 >dev.log 2>&1; then
    echo 'The local server cannot enforce Access' >&2
    exit 1
fi
grep -q 'Local serving refused' dev.log || { cat dev.log; exit 1; }
node "$root/js/access_test.mjs"
