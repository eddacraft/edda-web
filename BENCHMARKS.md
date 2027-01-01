# edda-web v0.2.0-rc.1 measurements

The showcase needs **zero client code for documentation**, **1,045 B of
Brotli-compressed JavaScript for the CLI page** and **33,008 B of
compressed JS and WASM for the two islands on the playground**. These
figures exclude HTML, styles, response headers and any requests an
interaction initiates.

## Reproduce the run

From a trusted framework checkout, use the [native toolchain](docs/installation.md)
with Node 24, gzip and Brotli on PATH. No network or Cloudflare account is
needed after the initial package fetch.

```sh
set -e
blood pkg fetch
mkdir -p target
node scripts/benchmark.mjs > target/benchmarks.json
```

[The script](scripts/benchmark.mjs) uses three temporary source copies
and shared Blood caches. It emits JSON with the environment, build samples,
Worker timings, verification result, route breakdown and asset sizes.
Check the exit status before reading redirected output. [CI](.github/workflows/ci.yml)
includes the JSON and checksum with the candidate on successful main
runs. To reproduce a specific run, use its `BUILD.txt` commit and compare
`environment` in both reports.

The playground built with Blood 0.0.30 on 2027-01-01 uses 3,404 B of
JavaScript and 29,604 B of WASM. The same demo on 0.0.28 used 26,655 B
of WASM. The tables below preserve the earlier local run on 2026-12-31,
before the demo labels changed. The host was Linux
6.17.0-41-generic x86-64 on an AMD Ryzen 7 5800X with 16 logical CPUs.
Tools were Blood 0.0.28, Clang and lld 22.1.8, Node 26.15.1, V8
14.6.202.34-node.59, gzip 1.13 and Brotli 1.2.1. Compiler, compression
and host differences can affect the result.

## Build time

Wall time in milliseconds includes process startup. The first build
starts without project outputs. The compiler, package and filesystem
caches may already be warm. The second build has no source changes.
The check is timed after an untimed check. The Worker build includes
the static site, verification, island cohort, application WASM and shim.

| Operation | Run 1 | Run 2 | Run 3 | Median |
| --- | ---: | ---: | ---: | ---: |
| First `blood build -o target/edda-web` | 7954.16 | 7457.01 | 7173.80 | 7457.01 |
| Same native build | 61.90 | 57.76 | 60.25 | 60.25 |
| `blood check --all-errors` | 29.90 | 32.99 | 32.18 | 32.18 |
| `edda-web verify` | 2513.79 | 2346.88 | 2337.87 | 2346.88 |
| `edda-web build --target cloudflare` | 6604.57 | 6292.66 | 6123.02 | 6292.66 |

## Local Worker timing

The test runs the generated Worker with a compiled module in place of
Wrangler's import. Times end when `fetch` resolves. They exclude process
startup, module file reads, JS import, request construction and parsing the
response. Percentiles use nearest rank.

| Workload | Samples | p50, ms | p95, ms | Range, ms |
| --- | ---: | ---: | ---: | ---: |
| Compile WASM, instantiate and serve the first `GET /api/health` in a fresh Node process | 10 | 5.6982 | 9.2136 | 4.9316–9.2136 |
| Sequential `POST /api/evaluate` with in-memory KV after 50 warm-ups | 500 | 0.1006 | 0.1706 | 0.0693–0.5330 |

The warm test validates each response and stored counter through 550.
The separate [Worker regression](js/edge_test.mjs) runs 5,000 evaluations
in one instance. Local WASM linear memory measured 1,179,648 bytes every
500 calls. The test compares calls 2,500 and 5,000 for this fixed input.
It does not measure total JS heap or prove memory stability for arbitrary
traffic. These timings exclude real storage and network latency. They
cannot predict Cloudflare cold starts, throughput or an end-user SLO.

## Transferred code and styles

Sizes are bytes from the last build. The script round-trips each file
through `gzip -n -9` and `brotli -q 11`. Pass the file name to each
compressor. Piping the same bytes to Brotli can change the result. The
script compares the measurements with the route manifest, checks the
scripts included in the HTML and requires both WASM modules to have
zero imports.

| File | Raw | gzip | Brotli | Where it runs |
| --- | ---: | ---: | ---: | --- |
| `/_edda/dom.min.js` | 2,848 | 1,219 | 1,045 | Browser, Tier 1 |
| `/_edda/island.min.js` | 9,162 | 3,801 | 3,404 | Browser, Tier 2 |
| `/_edda/islands/anvil_policy_eval_anvil_5c2fe9ef.wasm` | 94,267 | 34,123 | 29,604 | Browser, both islands |
| `/assets/site.cda6c2c0.css` | 9,350 | 2,278 | 1,895 | Browser, shared stylesheet |
| `worker.mjs` | 12,713 | 3,884 | 3,413 | Server |
| `edda_app.wasm` | 279,042 | 115,305 | 94,011 | Server |

The Worker stylesheet alias `/assets/site.css` has identical contents.
A page only needs one stylesheet. Both JS assets exist in the directory
even if a page uses neither. The two islands share a single fetch at
first activation. A separate preload caused two full transfers in WebKit.
The browser tests count requests on both the client and loopback server.

Tier 0 forbids scripts and client WASM. Tier 1 requires JS below 3,072 B.
The Tier 2 verifier permits at most 4,096 B JS and 65,536 B cohort WASM.
The JS suite also requires strictly less than 4,096 B. Source tests keep
the minified files below 3,072 and 10,240 raw bytes respectively. The
Tier 2 loader has room for **1,078 more raw bytes** under that strict limit.
CI checks these budgets and correctness. Timing values remain observations
because host load varies.

## Per-page receipts

The Worker renders `/status` locally without storage. Its route manifest
uses zero for dynamic HTML size. All other rows below use the emitted
HTML files. API responses are outside this table.

| Route | Tier | HTML raw | HTML gzip | HTML Brotli | Client JS + WASM Brotli |
| --- | ---: | ---: | ---: | ---: | ---: |
| `/` | 0 | 5,118 | 1,950 | 1,473 | 0 |
| `/docs` | 0 | 5,226 | 2,037 | 1,553 | 0 |
| `/docs/architecture` | 0 | 8,743 | 3,294 | 2,545 | 0 |
| `/docs/policy-packs` | 0 | 8,009 | 3,072 | 2,401 | 0 |
| `/docs/edda-web` | 0 | 6,313 | 2,609 | 1,975 | 0 |
| `/404.html` | 0 | 2,754 | 1,179 | 857 | 0 |
| `/cli` | 1 | 6,363 | 2,252 | 1,724 | 1,045 |
| `/playground` | 2 | 7,904 | 2,818 | 2,217 | 33,008 |
| `/status` | 0 | 3,617 | 1,425 | 1,083 | 0 |

For the machine-readable surfaces, the Brotli sizes were 571 B for
`llms.txt`, 3,702 B for `llms-full.txt`, 1,292 B for the route manifest,
467 B for OpenAPI, 174 B for the sitemap and 71 B for `robots.txt`.
The JSON report includes every per-page JSON-LD file.
