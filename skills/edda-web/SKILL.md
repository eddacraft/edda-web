---
name: edda-web
description: Build, verify and diagnose Blood sites with edda-web. Use for site and runner changes, Markdown, static builds, WASM islands, Cloudflare Workers, deployment checks or changes to edda-web framework packages.
---

# Work on an edda-web site

## Identify the workspace

Read the project's instructions and check the current branch and working
tree. Preserve local edits. Inspect `workspace.blood`, `package.blood`,
`package.lock` and any `edda.toml` before running commands. A site runner
is native code with your user privileges. Only execute trusted code.

- A standalone site has `edda.toml`, a native `runner/`, site files and
  vendored `pkg/` libraries. Use the installed `edda-web` CLI in that root.
- The framework checkout contains `cli/edda_web`, `pkg/`, `js/`, `sites/`
  and `tests/`. Build `target/edda-web` there. Its default site is the
  showcase. Changes to the embedded site require a new CLI build.
- The candidate uses Blood 0.0.30, Clang and lld 22, and Brotli. Check
  `edda-web --version` and the generated manifest. For a mismatch, see
  [migration](../../docs/migration.md). Find local tool paths in
  [installation](../../docs/installation.md).

Run `blood pkg fetch` once from the appropriate root for each fresh
checkout. Use `blood pkg fetch --offline` to confirm a primed cache.
Regenerate the lockfile only for deliberate dependency changes. Keep
compiler caches outside the checkout.

## Pick the smallest change

1. Reproduce the observed behaviour or add a failing check. Identify
   which routes, methods, content, assets or lifecycle transitions change.
2. Keep the core libraries, sites and islands at `caps: []` and
   `test_caps: []`. File access belongs in the runner or `edda_build`.
   Put storage and environment effects behind explicit providers.
   Keep Node, npm and bundlers out of the native build and runtime.
3. In a site, edit `site.blood` for views, routes and handlers, and
   `runner/runner.blood` for page inputs. Keep the runner's stdout for JSON.
   Use `edda_dom.text` for plain strings. Limit `raw_html` to trusted markup.
   See [the API examples](../../docs/api.md).
4. Check `.Static`, `.EdgeApi` and `.EdgeSsr` against the selected target.
   Match the method in the handler. Check rendered filenames and JSON-LD
   URLs for collisions. Use relative links from the declared document.
   When editing the showcase's `content/*.md`, update the matching raw
   string in `sites/eddacraft_public/docs_content.blood` too.
5. Keep private material out of prebuilt assets, public metadata and
   island props. A draft flag or `public_index: false` cannot protect an
   emitted page. Use [Access](../../docs/access.md) and application-level
   permissions for protected requests.

## Share articles with blodbok

Use [portable Markdown](../../docs/interchange.md) for a public article
that should render in both products. Keep metadata out of the body, map
sibling filenames to site routes and retain the single H1. Native TOML
still requires a boolean draft flag when present. Omit draft articles
before constructing the page list. The builder rejects an attached draft.
Run the [handbook checks](../../docs/handbook.md#rebuild-this-handbook)
after editing its sources. Build the starter example from the same article
and compare the resulting section anchors. Keep the generated edition
outside the source branch.

## Respect the runtime contract

| Tier | Check |
| --- | --- |
| 0 | No scripts or WASM in the generated page. The local dev server separately injects reload code. |
| 1 | One `/_edda/dom.min.js`. Both raw and Brotli sizes must be below 3,072 B. |
| 2 | One `/_edda/island.min.js` and one coalesced WASM module. Keep raw JS below 10,240 B, Brotli JS below 4,096 B and cohort Brotli at or below 65,536 B. |

The candidate loader is 9,162 raw bytes. Recheck before adding behaviour.
When changing a browser runtime, update source, minified JS and the
corresponding embedded asset in `pkg/edda_dom/runtime_assets.blood`
together. Run `node scripts/minify-runtime.mjs` rather than editing the
minified files by hand. Run the runtime and browser tests. Check SSR
adoption, focus, keyed node identity, command delivery, cancellation,
failed loads and disposal. See [browser commands](../../docs/api.md#keyed-rows-and-browser-commands).
An island entry must export the actual island lifecycle. Keep the server
entry separate.

For a Worker change, run the emitted shim with real WASM. Use deterministic
local doubles for storage and generated signing keys for Access. Exercise
missing bindings, failures and recovery. Check denial before protected
assets and storage. See [KV, D1 and R2](../../docs/storage.md) and
[Worker KV](../../docs/storage.md#worker-kv).

## Verify a standalone project

Run from the trusted site directory. Select only supported targets. For
an Access-enabled site use the Worker target. Static export and local
serving are disabled by design.

```sh
set -eu
blood check --all-errors
blood lint
blood test --engine native
edda-web verify
mkdir -p target
stage=$(mktemp -d target/check.XXXXXXXX)
edda-web build --target cloudflare --out-dir "$stage/cloud/output"
# For sites supporting static export, run this as well.
# edda-web build --target static --out-dir "$stage/public"
```

Use a new stage. The Worker build replaces the Wrangler file in its
output's parent directory. Inspect the HTML, routes, OpenAPI, JSON-LD,
`llms.txt`, `llms-full.txt`, sitemap, robots and `_headers`. Confirm the
correct origin and paths. Run an interaction on the actual delivery
target. Development-mode verification alone cannot qualify it.

## Verify framework changes

In a clean framework checkout use the toolchain above plus Node 24,
Python 3, npm, sandboxed Chrome and the Firefox and WebKit test builds.
See [browser setup](../../CONTRIBUTING.md#browser-checks). Check [CI](../../.github/workflows/ci.yml)
for the authoritative step order and slow-test timeouts.

```sh
set -eu
blood check --all-errors
blood lint
blood test --engine native \
  --timeout='edda_web.edda-web build and verify commands succeed in TempDir=180' \
  --timeout='edda_build.cloudflare build compiles coalesced Tier 2 island WASM, Edge Worker WASM, worker.mjs, and wrangler.toml=180'
node js/dom_test.mjs
blood build -o target/edda-web
./target/edda-web build --target cloudflare
bash tests/assets.sh --built
./target/edda-web verify
npm ci --prefix tests --ignore-scripts --no-audit --no-fund
node tests/browser.mjs
node tests/browser.mjs firefox
node tests/browser.mjs webkit
node js/edge_test.mjs
bash tests/access.sh
bash tests/external_workspace.sh --browser
python3 -I -B tests/preview_test.py -v
python3 -I -B tests/showcase_preview_test.py -v
python3 -I -B tests/check_deployment_test.py -v
python3 -I -B scripts/check-packages.py
python3 -I -B scripts/check-docs.py
python3 -I -B tests/handbook_test.py
```

For candidate checks on a clean commit run `bash scripts/package-rc.sh`
and `node scripts/benchmark.mjs > target/benchmarks.json`. Inspect the
archive checksums, provenance and [payload receipts](../../BENCHMARKS.md).

Report the revision, actual checks, counts, failures, skips, observed
bytes and any missing credentials or provider checks. Distinguish local
simulation, hosted CI, [preview](../../docs/previews.md), integration and
[deployment](../../docs/deployment.md). A local build authorises no
upload, migration, purchase or publication. Leave release and production
actions to an explicitly authorised operation.
