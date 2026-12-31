# Changelog

## 0.2.0-rc.1 · Unreleased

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
- The [preview publisher](docs/previews.md) accepts a checked artifact
  for an eligible same-repository PR and uses an isolated Worker with an
  asset binding and no production routes or data bindings. Publishing
  requires a protected GitHub environment and remains disabled by default.

### Qualification

- CI exercises clean source and SDK archives, package capabilities, public
  documentation, handbook staging and the installed CLI. Successful main
  runs retain archives, build metadata, checksums and a machine-readable
  [benchmark](BENCHMARKS.md) report for three days.
- An eligible hosted preview and a real Access user session still require
  operator acceptance. See [release readiness](docs/readiness.md) for scope,
  remaining checks and limitations. Candidate archives are published from
  verified CI runs rather than a Git release tag.
