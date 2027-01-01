#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cli="$root/target/edda-web"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# Node is only a test harness. Catch any CLI path that tries to invoke it.
node_bin="$(node -p process.execPath)"
mkdir "$tmp/bin"
cat > "$tmp/bin/node" <<'SH'
#!/bin/sh
touch "$node_called"
exit 90
SH
chmod +x "$tmp/bin/node"
export PATH="$tmp/bin:$PATH" node_called="$tmp/unexpected-node"

echo 'CLI-SITE@1 — standalone workspace'
cd "$tmp"
# CLI-SITE@1 A directory name can also be a Blood keyword.
"$cli" new test
(cd test && blood check --all-errors)
"$cli" new northern-demo
cd northern-demo
test -f edda.toml || { echo 'new did not create edda.toml' >&2; exit 1; }
grep -Fq 'caps: []' package.blood
blood test --engine native
sed -i 's/Zero-capability HTML/Northern fixture HTML/g' site.blood
"$cli" build --target static --out-dir public
grep -Fq 'Northern fixture HTML' public/index.html
grep -Fq 'northern_demo' public/_edda/routes.json
"$cli" verify --out-dir checked
grep -Fq 'Northern fixture HTML' checked/index.html

# Static deployments have no API. Development has GET handlers, but a
# navigation link to a POST-only handler is still broken.
cp site.blood site-before-links
sed -i '/let body = edda_dom.main_el/a\        edda_dom.a([edda_dom.attr("href", "/api/health")], [edda_dom.text("Health")]),' site.blood
if "$cli" build --target static --out-dir no-api >"$tmp/link-error" 2>&1; then
    echo "Static build accepted a link to a dynamic API" >&2
    exit 1
fi
grep -q 'broken_internal_link' "$tmp/link-error"
"$cli" verify
sed -i '/id: "health"/s/method: .Get/method: .Post/' site.blood
if "$cli" verify >"$tmp/link-error" 2>&1; then
    echo "Verification accepted a link to a POST endpoint" >&2
    exit 1
fi
grep -q 'broken_internal_link' "$tmp/link-error"
mv site-before-links site.blood

# Static hosts can redirect bare paths to slash-suffixed directory indexes.
# Add two sibling pages and follow their link from every served alias below.
cat >>site.blood <<'BLOOD'
pub fn guide() -> edda_dom.Document {
    let body = edda_dom.main_el([edda_dom.attr("id", "intro")], [
        edda_dom.raw_html(r##"<svg aria-hidden="true"><title/></svg><a href="next?lang=en#top">Next</a>"##),
        edda_dom.a([edda_dom.attr("href", "#intro")], [edda_dom.text("Here")]),
        edda_dom.a([edda_dom.attr("href", "./next/index.html?mode=a#%74op")], [edda_dom.text("Index")]),
    ])
    let doc = edda_dom.Document.new("Guide", "Guide", "https://example.com/docs/start", move body)
    move doc
}
BLOOD
sed -i 's|.home_document(), .None)],|.home_document(), .None),\n            edda_build.BuildPageInput.new("/docs/start", .Tier0, northern_demo.guide(), .None),\n            edda_build.BuildPageInput.new("/docs/next", .Tier0, northern_demo.home_document(), .None)],|' runner/runner.blood
# Raw fragments have unknown execution semantics. Check the new starter before
# continuing the existing raw-link compatibility cases with a legacy runner.
grep -Fq 'js_mode: "runtime"' runner/runner.blood
if "$cli" build --target static --out-dir directory-site >"$tmp/policy-error" 2>&1; then
    echo "Expected the constrained starter to reject raw HTML" >&2
    exit 1
fi
grep -Fq 'js_policy' "$tmp/policy-error"
sed -i '/js_mode: "runtime"/d' runner/runner.blood
"$cli" build --target static --out-dir directory-site
grep -Fq 'href="/docs/next?lang=en#top"' directory-site/docs/start/index.html

# Verify the files a consumer can read, independently of the build receipt.
"$node_bin" --input-type=module <<'JS'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read = path => readFileSync("directory-site/" + path)
const {routes, origin} = JSON.parse(read("_edda/routes.json"))
const pages = routes.filter(r => r.mode === "Static")
assert.deepEqual(pages.map(r => r.path).sort(), ["/", "/docs/next", "/docs/start"])
for (const page of pages) {
    assert.equal(read(page.html_file).byteLength, page.html_bytes)
    const article = JSON.parse(read(page.json_ld_url.slice(1)))
    assert.equal(article.url, origin.replace(/\/$/, "") + page.path)
}
JS

# A second page would overwrite a directory index or only its JSON-LD.
# Preserve a known-good index even when the caller reuses an output directory.
cp runner/runner.blood runner-valid
mkdir -p collision/site/static/docs/start
printf 'previous build\n' >collision/site/static/docs/start/index.html
for alias in /docs/start/index.html /docs__start; do
    sed "s|new(\"/docs/next\"|new(\"$alias\", .Tier0, northern_demo.home_document(), .None), edda_build.BuildPageInput.new(\"/docs/next\"|" \
        runner-valid >runner/runner.blood
    if "$cli" verify >"$tmp/path-error" 2>&1; then
        echo "Verification allowed a second output for /docs/start via $alias" >&2
        exit 1
    fi
    grep -Fq 'output_collision' "$tmp/path-error"
    grep -Fq "$alias" "$tmp/path-error"
    grep -Fq '/docs/start' "$tmp/path-error"
    if "$cli" build --target cloudflare --out-dir collision/site >"$tmp/path-error" 2>&1; then
        echo "Worker build accepted overlapping files" >&2
        exit 1
    fi
    grep -Fq 'output_collision' "$tmp/path-error"
    grep -Fxq 'previous build' collision/site/static/docs/start/index.html
    test ! -e collision/wrangler.toml
done
mv runner-valid runner/runner.blood
echo 'RC-005 distinct pages match their receipts and conflicting outputs fail before writes'

# JSON-LD must not replace a runtime or point readers at the route manifest.
cp site.blood site-valid
mkdir -p previous/_edda
printf 'previous runtime\n' >previous/_edda/dom.min.js
printf 'previous manifest\n' >previous/_edda/routes.json
cp -R previous reserved
reject_metadata_output() {
    local path=$1
    shift
    sed "/let doc = edda_dom.Document.new(\"Guide\"/a\\    doc.json_ld_url = \"$path\"" site-valid >site.blood
    if "$cli" "$@" --out-dir reserved >"$tmp/path-error" 2>&1; then
        echo "CLI accepted /docs/start metadata at $path" >&2
        exit 1
    fi
    grep -Fq 'output_collision' "$tmp/path-error"
    grep -Fq '/docs/start' "$tmp/path-error"
    grep -Fq "$path" "$tmp/path-error"
    diff -r previous reserved
}
reject_metadata_output /_edda/dom.min.js build --target static
reject_metadata_output /_edda/routes.json verify
reject_metadata_output /_edda/openapi.json build --target cloudflare
test ! -e wrangler.toml
mv site-valid site.blood
echo 'RC-007 reserved metadata paths fail without changing existing output'

if [[ ${1:-} == --browser ]]; then
    # A policy enables Worker-first routing. The guide remains public.
    cp runner/runner.blood runner-original
    sed -i '/edge_wasm_entry:/a\        access_paths: ["/portal"],' runner/runner.blood
    "$cli" build --target cloudflare --out-dir protected/output
    grep -qx 'run_worker_first = true' protected/wrangler.toml
    mv runner-original runner/runner.blood
fi

# Use a different route and a real request body to exclude showcase or fixed replies.
sed -i -e 's|/api/health|/api/northern|g' \
       -e '/if req.method != "GET"/i\    if req.method == "PUT" && req.header("cookie") != .Some("CF_Authorization=fixture; theme=light") { return edda_edge.EdgeResponse.text(400u16, "modified cookie") }' \
       -e '/if req.method != "GET"/i\    if req.method == "PUT" { return edda_edge.EdgeResponse.text(200u16, req.header("x-edda-client") ?? "missing") }' \
       -e '/if req.method != "GET"/i\    if req.method == "POST" { return edda_edge.EdgeResponse.text(201u16, req.body) }' \
       -e 's/\\"ok\\"/\\"north\\"/g' site.blood
"$cli" build --target cloudflare --out-dir preview/output
grep -Fq 'Northern fixture HTML' preview/output/static/index.html
grep -Fq '/api/northern' preview/output/static/_edda/routes.json
grep -Fq 'name = "northern-demo"' preview/wrangler.toml
grep -Fq 'main = "output/worker.mjs"' preview/wrangler.toml
grep -Fq 'directory = "./output/static"' preview/wrangler.toml
# Supply the compiled module just as Workers does, leaving the generated host intact.
"$node_bin" --input-type=module <<'JS'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
globalThis.moduleForWorker = new WebAssembly.Module(readFileSync('preview/output/edda_app.wasm'))
const source = readFileSync('preview/output/worker.mjs', 'utf8').replace(
    'import wasmModule from "./edda_app.wasm";',
    'const wasmModule = globalThis.moduleForWorker;')
const {default: worker} = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
const url = 'https://example.com/api/northern'
const health = await worker.fetch(new Request(url), {})
assert.equal(health.status, 200)
assert.deepEqual(await health.json(), {status: 'north'})
// A public-only Worker retains application headers outside the reserved environment namespace.
const custom = await worker.fetch(new Request(url, {method: 'PUT', headers: {
  'x-edda-client': 'north-client', cookie: 'CF_Authorization=fixture; theme=light'
}}), {})
assert.equal(custom.status, 200)
assert.equal(await custom.text(), 'north-client')
const body = 'north'.repeat(5000)
const reply = await worker.fetch(new Request(url, {method: 'POST', body}), {})
assert.equal(reply.status, 201)
assert.equal(await reply.text(), body)
JS

stop_dev() {
    if [[ -n "${pid:-}" ]]; then
        kill "$pid" 2>/dev/null || true
        wait "$pid" || true
        pid=
    fi
}
trap 'stop_dev; rm -rf "$tmp"' EXIT
start_dev() {
    local port
    port=$("$node_bin" --input-type=module <<'JS'
import net from 'node:net'
const server = net.createServer().listen(0, '127.0.0.1', () => {
    console.log(server.address().port)
    server.close()
})
JS
)
    url="http://127.0.0.1:$port"
    "$cli" dev --port "$port" --out-dir "$tmp/dev-$port" >"$tmp/dev.log" 2>&1 &
    pid=$!
    for _ in {1..900}; do
        if ! kill -0 "$pid" 2>/dev/null; then break; fi
        if curl -fs --max-time 1 "$url/" >"$tmp/home"; then return; fi
        sleep 0.1
    done
    cat "$tmp/dev.log" >&2
    exit 1
}

start_dev
grep -Fq 'Northern fixture HTML' "$tmp/home"
grep -Fq 'data-edda-dev-reload' "$tmp/home"
"$node_bin" --input-type=module - "$url" <<'JS'
import assert from 'node:assert/strict'
const root = process.argv[2]
for (const suffix of ['', '/', '/index.html']) {
    const page = await fetch(root + '/docs/start' + suffix)
    assert.equal(page.status, 200)
    const html = await page.text()
    assert.doesNotMatch(html, /<base /)
    const next = new URL(html.match(/<a href="([^"]+)"/)[1], page.url)
    assert.equal(next.href, root + '/docs/next?lang=en#top')
    const response = await fetch(next)
    assert.equal(response.status, 200)
    assert.match(await response.text(), /id="top"/)
}
JS
if [[ ${1:-} == --browser ]]; then
    "$node_bin" "$root/tests/navigation.mjs" "$url"
fi
[[ "$(curl -fsS "$url/api/northern")" == '{"status":"north"}' ]]
[[ "$(curl -fsS -d 'runner payload' "$url/api/northern")" == 'runner payload' ]]
mv target/northern_demo_runner.main target/saved-runner
[[ "$(curl -sS -o "$tmp/error" -w '%{http_code}' "$url/api/northern")" == 502 ]]
grep -Fq 'site runner fetch' "$tmp/error"
mv target/saved-runner target/northern_demo_runner.main
stop_dev

echo 'CLI-ERROR@1 — invalid manifest and failed site runner'
reject_build() {
    if "$cli" build --target static --out-dir rejected >"$tmp/rejection" 2>&1; then
        echo 'unexpected build success' >&2
        exit 1
    fi
    grep -Fq "$1" "$tmp/rejection" || { cat "$tmp/rejection" >&2; exit 1; }
    [[ ! -e rejected/index.html ]]
    if grep -Fq eddacraft_public "$tmp/rejection"; then exit 1; fi
}

mv edda.toml saved.toml
reject_build 'edda.toml'
printf 'runner = [\n' > edda.toml
reject_build 'invalid edda.toml'
printf 'runner = 42\n' > edda.toml
reject_build 'edda.toml: expected runner'
printf 'runner = "absent_runner.main"\n' > edda.toml
reject_build 'compiling site runner'
mv saved.toml edda.toml
cp runner/runner.blood saved-runner
sed -i '/let args = std.os.args()/a\        if args[0] == "build" { return 17u8 }' runner/runner.blood
reject_build 'site runner build failed (code(17))'
mv saved-runner runner/runner.blood

echo 'CLI-LOCAL@1 — bundled showcase'
cd "$root"
"$cli" build --target static --out-dir "$tmp/showcase"
grep -Fq eddacraft "$tmp/showcase/index.html"
grep -Fq 'href="/status">View the Worker demo</a>' "$tmp/showcase/index.html"
grep -Fq 'Static builds explain' "$tmp/showcase/llms-full.txt"
grep -Fq 'no live telemetry' "$tmp/showcase/status/index.html"
start_dev
grep -Fq eddacraft "$tmp/home"
curl -fsS "$url/api/health" >"$tmp/health"
grep -Fq '"service":"eddacraft-edge"' "$tmp/health"
stop_dev
[[ ! -e "$node_called" ]]
echo 'CLI-SITE@1 CLI-ERROR@1 CLI-LOCAL@1 passed'
