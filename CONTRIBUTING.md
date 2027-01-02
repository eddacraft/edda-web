# Contributing to edda-web

Start with the [README](README.md) and [installation guide](docs/installation.md).
Report security issues [privately](SECURITY.md).

Contributions to edda-web are licensed under [Apache-2.0](LICENSE). Only submit
material you have permission to contribute. Update the
[acknowledgements](ACKNOWLEDGEMENTS.md) and notices for dependency changes.

## Work locally

Use a trusted checkout and the pinned Blood toolchain. Run these checks from
the repository root with a fresh `dist/`. The Cloudflare build writes
`wrangler.toml` in the checkout. No deployment credentials are needed.

```sh
blood pkg fetch
blood check --all-errors
blood lint
blood test --engine native
blood build -o target/edda-web
./target/edda-web verify
./target/edda-web build --target cloudflare
python3 -I -B scripts/check-packages.py
python3 -I -B scripts/check-docs.py
python3 -I -B tests/handbook_test.py
```

Use the [CI workflow](.github/workflows/ci.yml) for cold build test timeouts
and the [browser checks](#browser-checks) below for UI or runtime changes.
Run `bash scripts/package-rc.sh` on a clean commit for SDK or starter changes.
It exercises installation in a fresh directory and checks vendored notices.

## Browser checks

From the framework root after a Cloudflare build, use Node 24, npm and
Chrome with its sandbox enabled. Set `CHROME_BIN` when Chrome lives outside
`/usr/bin/google-chrome`. The three pinned npm dependencies are test-only.

```sh
npm ci --prefix tests --ignore-scripts --no-audit --no-fund
node js/dom_test.mjs
node js/check_minjs.mjs
node tests/browser.mjs
bash tests/external_workspace.sh --browser
```

To repeat the other two engines, install the Playwright builds on a
supported test machine. CI adds `--with-deps` on a disposable Ubuntu
runner to install missing system libraries.

```sh
tests/node_modules/.bin/playwright-core install firefox webkit
node tests/browser.mjs firefox
node tests/browser.mjs webkit
```

Each engine checks layout and runs axe on ten routes at 320, 360 and
1,280 pixels. Separate journeys exercise keyboard interaction, focus,
simulated clipboard replies, failure recovery, WASM commands and disposal.
The loopback server and the browser both check that two islands share
a single WASM request. The standalone Chrome test follows bare, directory
and index URLs on the native server, static files and a local Worker
asset binding. These checks cannot certify accessibility or cover real
mobile hardware.

## Keep changes reviewable

- Work on a branch. Include a test that demonstrates the behaviour and
  describe how to reproduce it. Record the checks you ran and any skipped
  environments in your pull request.
- Preserve the zero-capability libraries, site and islands. Keep host I/O
  explicit and Node out of the native build and runtime. Measure changes
  to client assets against the [payload budgets](BENCHMARKS.md).
- Update the [changelog](CHANGELOG.md) for changes visible to adopters.
  Keep examples, associated embedded source and the agent guide consistent.
- Use synthetic fixtures. Leave out credentials, personal data, local
  settings, generated sites, dependency caches and release archives.
- Keep publication, preview approvals and production deployments separate
  from code review. See the [candidate assessment](docs/readiness.md).

## Optional handbook comparison

The existing handbook browser check remains required. The [advisory
shadow](tests/handbook-shadow/README.md) compares it with an independently
built Blood client in a disposable Linux environment. No private checkout
or shadow tooling is needed to contribute.
