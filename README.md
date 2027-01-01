# edda-web

Build documentation sites, marketing pages and interactive web
applications in [Blood](https://github.com/anomalyco/blood). Render
static HTML by default, attach small DOM actions or freestanding
WebAssembly islands only on pages that declare them, and add Cloudflare
Worker routes for server rendering, APIs, storage and authenticated
requests.

Explore the
**[live Cloudflare Worker showcase](https://edda-web-preview.anvil-spikes.workers.dev)**
— zero-script documentation at `/docs`, Tier 1 keyboard tabs at `/cli`,
two coalesced WASM islands at `/playground`, Edge WASM SSR at `/status`
and JSON health at `/api/health` (hosted in an isolated preview account
with `ASSETS` only and no `KV` binding).

**v0.2.0-rc.1 is a release candidate for evaluation.** Download the
verified
[Linux x86-64 SDK](https://github.com/eddacraft/edda-web/releases/download/v0.2.0-rc.1/edda-web-0.2.0-rc.1-linux-x86_64.tar.gz),
[source archive](https://github.com/eddacraft/edda-web/releases/download/v0.2.0-rc.1/edda-web-0.2.0-rc.1-source.tar.gz),
[build provenance](https://github.com/eddacraft/edda-web/releases/download/v0.2.0-rc.1/BUILD.txt)
and
[SHA-256 checksums](https://github.com/eddacraft/edda-web/releases/download/v0.2.0-rc.1/SHA256SUMS)
from the
[v0.2.0-rc.1 GitHub prerelease](https://github.com/eddacraft/edda-web/releases/tag/v0.2.0-rc.1),
and read the [readiness assessment](docs/readiness.md),
[changelog](CHANGELOG.md), [installation guide](docs/installation.md)
and [upgrade guide](docs/migration.md) before adopting it. General
`v0.2.0` release and authenticated production portals still require
the hosted PR preview and live Cloudflare Access operator checks.

## Choose a project

Use **edda-web** to program routes, views, browser interactions and
Worker handlers in Blood. For searchable manuals, we use blodbok, a
separate Markdown site generator currently in private preview.

Read the [edda-web handbook](docs/handbook.md) directly on GitHub.
We build it with blodbok and render [the same tutorial](docs/portable/first-page.md)
in the standalone site example. See [sharing articles](docs/interchange.md).

## Standalone sites

Use Linux x86-64 with Blood 0.0.28, Clang and lld 22, and Brotli.
[Install the toolchain and SDK](docs/installation.md) first. With
`edda-web` on `PATH` and the Blood dependency cache primed, create,
verify and build a standalone workspace outside the framework checkout:

```sh
edda-web new my-app
cd my-app
blood check --all-errors
blood lint
blood test --engine native
edda-web verify
edda-web build --target static --out-dir public
edda-web build --target cloudflare --out-dir cloud/output --worker-name my-app
```

Edit `home_document()` and `routes()` in `site.blood`, and register
static documents in `bundle()` in `runner/runner.blood`. Follow the
[first page walkthrough](docs/portable/first-page.md) or the
[three-page Markdown tutorial](docs/installation.md#add-a-markdown-page)
to emit static HTML and `llms-full.txt` from one source.

Only run trusted projects. The CLI compiles and executes the native
entry in `edda.toml` with your user privileges. `edda-web new` vendors
the seven framework packages together with their Apache-2.0 licence and
Blood notices under `pkg/`. Commit `pkg/`, the manifests,
`package.lock`, `runner/`, tests and site files together. Run
`blood pkg fetch` on each fresh checkout; replacing the CLI binary alone
leaves vendored libraries unchanged.

## Run the showcase

Browse the deployed edition at
[edda-web-preview.anvil-spikes.workers.dev](https://edda-web-preview.anvil-spikes.workers.dev),
or build the CLI and serve the bundled showcase locally from a trusted
framework checkout with a fresh `dist/`. The Cloudflare build also
writes `wrangler.toml` in the checkout root.

```sh
blood pkg fetch
blood build -o target/edda-web
export PATH="$PWD/target:$PATH"
edda-web --version
edda-web verify
edda-web build --target cloudflare
edda-web dev --port 4173
```

Open [http://127.0.0.1:4173/](http://127.0.0.1:4173/), use the keyboard
to switch tabs at `/cli`, try both coalesced WASM islands at
`/playground`, and inspect `/status` for server-rendered HTML and
`/api/health` for JSON. Stop the server with Ctrl+C and restart after
editing Blood or Markdown.

## Architecture and payload budgets

| Layer | Contract |
| --- | --- |
| `edda_dom`, `edda_router`, `edda_content`, `edda_island`, `edda_edge`, `edda_verify` | Pure Blood libraries with `caps: []` and `test_caps: []`. Views receive inputs explicitly. |
| Site and island packages | Zero ambient capabilities. The browser and Worker execute host commands on behalf of these packages. |
| `edda_build`, CLI and site runner | Trusted native build, file, compiler and local dev server operations. Native builds and runtime need no Node, npm or bundler. |
| Browser | Static HTML (Tier 0), a small delegated action module (Tier 1), or an island loader and one freestanding WASM cohort per route shape (Tier 2). |
| Cloudflare Worker | Static assets, a generated ES module and freestanding application WASM. Bind only the storage and identity services a handler uses. |

| Tier | Showcase route | Brotli runtime | Budget |
| --- | --- | ---: | --- |
| 0 | `/docs` | 0 B | No scripts or WASM |
| 1 | `/cli` | 981 B JS | JS < 3,072 B |
| 2 | `/playground` | 3,039 B JS + 26,701 B WASM | JS ≤ 4,096 B and WASM ≤ 65,536 B |

The JavaScript test suite enforces a strict Tier 2 loader limit below
4,096 B compressed (8,192 B raw). Runtime figures exclude HTML and CSS,
and both islands on `/playground` share a single WASM download. See
[measurements and reproduction steps](BENCHMARKS.md).

Builds also emit `/_edda/routes.json`, `/_edda/openapi.json`, per-page
Schema.org JSON-LD, `/llms.txt`, `/llms-full.txt`, `/robots.txt` and
`/sitemap.xml`. Treat every generated file as public and keep drafts and
private data out of build inputs even when Access protects Worker paths.

## Documentation

- **Get started:** [Handbook overview](docs/handbook.md),
  [installation](docs/installation.md) and
  [first page tutorial](docs/portable/first-page.md).
- **Build applications:** [API reference](docs/api.md) (CLI commands,
  routing, views, Markdown,
  [keyed rows and browser commands](docs/api.md#keyed-rows-and-browser-commands)
  and Edge handlers), [portable Markdown](docs/interchange.md),
  [KV, D1 and R2 storage](docs/storage.md) and
  [Cloudflare Access](docs/access.md).
- **Operate and qualify:** [Deployment](docs/deployment.md),
  [isolated Worker previews](docs/previews.md),
  [upgrade guide](docs/migration.md),
  [troubleshooting](docs/troubleshooting.md),
  [release readiness](docs/readiness.md), [benchmarks](BENCHMARKS.md)
  and the [agent workflow guide](skills/edda-web/SKILL.md).

## Verification and contributing

`edda-web verify` checks links, anchors, tiers and payload budgets and
proves reachability across the declared navigation graph using
development routes. Always build and smoke-test your real static or
Cloudflare target in a fresh output directory as well: static hosts have
no Worker handlers, so the static showcase renders an explanatory status
page at `/status`.

[CI](.github/workflows/ci.yml) runs native Blood checks, DOM and Worker
simulations, Chrome, Firefox and WebKit layout and axe suites, Access
denials, preview and handbook checks, archive rehearsals and payload
measurements without deployment credentials. See the
[contribution guide](CONTRIBUTING.md) (including
[local browser checks](CONTRIBUTING.md#browser-checks)) and
[security policy](SECURITY.md).

edda-web is licensed under the [Apache License 2.0](LICENSE). See
[acknowledgements](ACKNOWLEDGEMENTS.md) for Blood and third-party
notices.
