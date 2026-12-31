#!/usr/bin/env bash
# Run from a clean output directory. CI already has a showcase build.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ${1:-} != --built ]]; then
    ./target/edda-web build --target cloudflare
fi

node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const asset = path => readFileSync('dist/static' + path)
const routes = JSON.parse(asset('/_edda/routes.json')).routes
const playground = routes.find(r => r.path === '/playground')
const module = new WebAssembly.Module(asset(playground.cohort_wasm_url))
assert.deepEqual(WebAssembly.Module.imports(module), [])
const wasm = new WebAssembly.Instance(module).exports
wasm.__wasm_call_ctors?.()
function text(value) {
    const bytes = Buffer.from(value)
    const ptr = wasm.blood_alloc(bytes.length, 16)
    new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes)
    return [ptr, bytes.length]
}
const handle = wasm.edda_island_open(...text('anvil_policy_eval'), ...text('{}'))
const cap = 32768, out = wasm.blood_alloc(cap, 16)
assert.ok(wasm.edda_island_hydrate(handle, out, cap) > 0)
// The tenth binding in the showcase view is RunEval.
const n = wasm.edda_island_event(handle, 9, ...text('{}'), out, cap)
assert.match(Buffer.from(wasm.memory.buffer, out, n).toString(), /Runs: 2/)
assert.equal(wasm.edda_island_close(handle), 1)
console.log('Emitted cohort hydrated, handled a click and closed')

const css = asset('/index.html').toString().match(/href="(\/assets\/site\.[a-f0-9]+\.css)"/)[1]
const headers = asset('/_headers').toString().trim().split(/\n\n/).map(rule => rule.split('\n'))
const policy = path => headers.filter(([pattern]) => path.startsWith(pattern.replace(/\*$/, '')) &&
    (pattern.endsWith('*') || path === pattern)).flat().filter(line => line.includes('Cache-Control:'))
assert.deepEqual(policy(css), ['  Cache-Control: public, max-age=31536000, immutable'])
for (const path of [playground.cohort_wasm_url, '/_edda/dom.min.js', '/_edda/island.min.js', '/assets/site.css']) {
    assert.deepEqual(policy(path), ['  Cache-Control: no-cache'], path)
}
console.log('Stable URLs revalidate, hashed CSS is immutable')

const shim = readFileSync('dist/worker.mjs', 'utf8').replace(
    'import wasmModule from "./edda_app.wasm";', 'const wasmModule = null;')
const {createEddaWorker} = await import('data:text/javascript;base64,' + Buffer.from(shim).toString('base64'))
const worker = createEddaWorker(new WebAssembly.Module(readFileSync('dist/edda_app.wasm')))
for (const [path, status] of [['/status', 200], ['/no-such-page', 404]]) {
    const response = await worker.fetch(new Request('https://site.test' + path), {})
    assert.equal(response.status, status)
    const href = (await response.text()).match(/rel="stylesheet" href="([^"]+)"/)[1]
    assert.deepEqual(asset(href), asset(css))
}
console.log('Worker status and 404 stylesheets resolve to the built CSS')
JS

# Editing only the implementation must invalidate cached bytes even when the
# cohort (and hence its URL) stays the same.
cli=$PWD/target/edda-web
old=$PWD/dist/static/_edda/islands
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
cp -R pkg sites cli js package.blood package.lock workspace.blood blood-lint.json "$fixture/"
mkdir "$fixture/tests"
for manifest in tests/*/package.blood; do cp -R "${manifest%/*}" "$fixture/tests/"; done
cd "$fixture"
sed -i 's/Validate Pre-Write Gate/Check Pre-Write Gate/' sites/eddacraft_islands/islands.blood
blood pkg fetch --offline
"$cli" build --target cloudflare >build.log || { cat build.log; exit 1; }
for previous in "$old"/*.wasm; do
    next=dist/static/_edda/islands/${previous##*/}
    test -s "$next"
    if cmp -s "$previous" "$next"; then
        echo "Edited island still has identical bytes at $next" >&2
        exit 1
    fi
    sha256sum "$previous" "$next"
done
