# Changelog

## Unreleased

- Add `edda-web new login --credentials` for a fixed, script-free sign-in
  form. Blood checks the typed profile and the CLI verifies the final
  HTML, policy and file inventory. See the [walkthrough](docs/credentials.md)
  for native receiver and hosting requirements.

- Keep the development server on loopback Host values and same-origin
  requests, and only serve files inside the static directory.
- Keep build output inside `--out-dir`, including page files and JSON-LD
  URLs, and reject non-canonical front matter paths.
- Recreate the Worker WASM instance after a trap so later requests still
  run. Fixes #7.
- Apply the static HTML attribute policy to island nodes so `on*` handlers
  and `javascript:` URLs are omitted on the client path as well as in SSR.
- Forget descendants when an island patch removes a subtree or clears
  children, so the runtime node map no longer grows across add/remove cycles.
- Hydrate controlled form fields from the live DOM so browser-restored
  inputs update the island model instead of overwriting the restored value.
- Restore the theme toggle preference from `localStorage` when the runtime
  installs.
- Reuse a document-level cohort WASM fetch across `installIslands` calls
  on the same page.
- Move the development workspace, starter and preview builds to Blood
  0.0.30. Refresh the CLI and vendored libraries together. The published
  v0.2.0-rc.1 archives still use Blood 0.0.28.
- `edda-web new` refuses an empty name, `.`, `..` and the current
  directory, and refuses a non-empty target unless `--force` is passed.
- The router percent-decodes each path segment once before matching, so
  encoded literals such as `/docs/architectur%65` hit the same route as
  the decoded spelling. Encoded separators are rejected.
- Access signing-key fetches for an unknown `kid` wait 10 seconds before
  fetching that kid again. A different new kid can still refresh during
  rotation. Access builds require compatibility date 2026-12-22 or later
  and emit `fetch_redirect_error`.
- Link verification treats non-`javascript:`/`vbscript:` URI schemes as
  external and ignores markup the HTML policy drops.
- `edda-web dev` clears `target/dev-dist/static` before building. KV
  TTLs below 60 seconds fail locally. Preview cleanup still runs when a
  PR closes after the author has lost write access.
- Site budget tests measure the embedded runtime Brotli sizes. CI checks
  that `js/*.min.js` is derived from the readable sources.
- Showcase policy packs document the playground rule IDs, bind secrets
  through Worker secret bindings, and forward `EDDA_REGION` as a public
  environment key.

## 0.2.0-rc.1 · 2027-01-01

- Qualify the CLI, starter, Worker and WASM islands on Blood 0.0.28.
  Refresh the CLI and vendored framework together.
- Publish the searchable handbook with blodbok. Share public H1-first
  articles through the portable parser and a filename-to-route map.
- Reject non-boolean draft values and stop a build before writing a page
  that carries draft metadata.
- Start the showcase with an edda-web project and keep the anvil policy
  simulation as an interactive example.
- Include the Apache licence, acknowledgements and Blood notices in
  reviewed source and SDK archives and alongside the starter libraries.

This release candidate builds on `v0.1.0` and targets Blood 0.0.28.
Read [migration](docs/migration.md) before refreshing an existing site.

### Site authors

- `edda-web new` now creates a standalone, locked workspace with a native
  runner, WASM entry and seven vendored libraries. Build and serve outside
  this repository. The starter reports runner failures and returns 405
  for writes to the GET-only health endpoint.
- `edda-web --version` reports the framework version used by the CLI.
  The built route manifest and OpenAPI document identify the libraries
  used by the site. The [Markdown example](docs/installation.md#add-a-markdown-page)
  produces HTML and agent-readable content from one article.
- Relative links, directory and index aliases, fragments and HTTP methods
  now participate in target-aware checks. The static showcase includes a
  status explanation. Worker status and error pages can load their CSS.
- A build rejects page files that would overwrite another page's HTML
  or JSON-LD or a generated framework file. The diagnostic identifies
  the affected route and the conflicting path before any files change.
- The builder fails when a required island entry is missing or fails to
  compile. Stable JS, cohort WASM and CSS alias URLs revalidate. Hashed
  stylesheets keep their immutable cache policy.

### Interactive applications

- Keyed rows preserve DOM identity through moves. Islands can issue fetch,
  timer and navigation commands and dispose of pending work.
- A failed module load can be retried. The browser runtime handles signed
  WASM handles, concurrent installation and late responses.
- The showcase adds keyboard navigation, visible focus, accurate clipboard
  feedback and layouts for small screens. Chrome, Firefox and WebKit
  exercise real WASM interactions, layouts and axe checks in CI.
- The runtime fetches the shared WASM module when the first island
  activates. Removing the HTML preload avoids a duplicate transfer in
  WebKit. The first activation can now wait for that request.

### Cloudflare

- Worker requests can suspend and resume around KV reads and writes,
  parameterised D1 operations and R2 put, get and delete. R2 objects are
  bounded at 65,536 bytes. See [storage limits and failure handling](docs/storage.md).
- Opt into [Access](docs/access.md) with `access_paths`. The Worker checks
  a configured user assertion before serving protected assets or running
  a handler. Static export and local serving refuse a protected build.
- `edda-web build` accepts `--origin URL` (and `EDDA_ORIGIN`) to target
  deployment-specific hostnames across canonical links, Schema.org
  JSON-LD, `sitemap.xml`, `robots.txt`, `llms.txt`, `llms-full.txt`,
  `/_edda/routes.json` and `/_edda/openapi.json`. Showcase Edge SSR
  routes derive their canonical URL from the incoming request hostname.
- The [preview publisher](docs/previews.md) accepts a checked artifact
  for an eligible same-repository PR, retargets static discovery and
  canonical URLs to the preview Worker hostname, and uses an isolated
  Worker with an asset binding and no production routes or data bindings.
  Publishing requires a protected GitHub environment and remains disabled
  by default.

### Qualification

- CI exercises clean source and SDK archives, package capabilities, public
  documentation, handbook staging and the installed CLI. Successful main
  runs retain archives, build metadata, checksums and a machine-readable
  [benchmark](BENCHMARKS.md) report for three days, and the reviewed
  `v0.2.0-rc.1` candidate archives and `SHA256SUMS` are published on the
  `v0.2.0-rc.1` GitHub prerelease.
- `scripts/check-deployment.py` verifies deployed `/robots.txt`,
  `/_edda/routes.json`, `/_edda/openapi.json`, `/llms.txt`,
  `/llms-full.txt`, every `/sitemap.xml` `<loc>` response, per-page
  canonical and JSON-LD URLs, dynamic Edge SSR canonicals and
  `/api/health`.
- An eligible hosted preview and a real Access user session still require
  operator acceptance. See [release readiness](docs/readiness.md) for scope,
  remaining checks and limitations.
