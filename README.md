# ![edda-web — A Blood-native web framework](docs/assets/edda-web.svg)

[**Live showcase**](https://edda-web-preview.anvil-spikes.workers.dev) · [Quickstart](#run-the-showcase) · [Handbook](docs/handbook.md) · [API](docs/api.md) · [Benchmarks](BENCHMARKS.md) · [CI](https://github.com/eddacraft/edda-web/actions/workflows/ci.yml) · [Contributing](CONTRIBUTING.md)

**0 B of JavaScript for the docs. One WebAssembly download for two interactive tools.**

edda-web lets you write pages, browser interactions and server handlers in
[Blood](https://github.com/anomalyco/blood). You set a runtime budget for
each route. The build fails if a page ships more client code than its tier allows.

| `ROUTE` | `BEHAVIOUR` | `JS` | `WASM` |
| --- | --- | ---: | ---: |
| `/docs` | Read the guide with JavaScript disabled | `0 B` | `0 B` |
| `/cli` | Switch tabs and copy a command | `1,045 B` | `0 B` |
| `/playground` | Simulate an anvil decision and inspect a sample receipt | `3,404 B` | `29,560 B` |

The playground uses anvil as an example. The simulation runs in your browser and cannot enforce repository policy.

edda-web renders both tools as HTML. The simulator starts on page load.
The receipt inspector starts when it comes into view. Both use the same WASM module.

[Showcase measurements](BENCHMARKS.md) use Brotli compression and exclude HTML and CSS.

**[v0.2.0-rc.1](https://github.com/eddacraft/edda-web/releases/tag/v0.2.0-rc.1)** · [Linux x86-64 SDK](https://github.com/eddacraft/edda-web/releases/download/v0.2.0-rc.1/edda-web-0.2.0-rc.1-linux-x86_64.tar.gz) · [Source archive](https://github.com/eddacraft/edda-web/releases/download/v0.2.0-rc.1/edda-web-0.2.0-rc.1-source.tar.gz) · [Build provenance](https://github.com/eddacraft/edda-web/releases/download/v0.2.0-rc.1/BUILD.txt) · [SHA-256 checksums](https://github.com/eddacraft/edda-web/releases/download/v0.2.0-rc.1/SHA256SUMS) · [Changelog](CHANGELOG.md)

> `[ NOTE ]` This release candidate is for evaluation.
> Hosted previews and live Cloudflare Access sign-in still need
> [operator verification](docs/readiness.md) before production adoption.

## `RUN THE SHOWCASE`

[Explore the live Worker](https://edda-web-preview.anvil-spikes.workers.dev)
or run it locally. The hosted showcase uses an isolated Cloudflare account
with only the `ASSETS` binding. It has no KV store.

[Install Blood 0.0.30, Clang and lld 22, and Brotli](docs/installation.md#prepare-the-toolchain).
You can build and run the site without Node.js, npm or a JavaScript bundler.

> `[ WARN ]` Build only trusted projects. The native runner executes with your permissions.

```sh
git clone https://github.com/eddacraft/edda-web.git
cd edda-web
blood pkg fetch
blood build -o target/edda-web
export PATH="$PWD/target:$PATH"
edda-web verify
edda-web dev --port 4173
```

Open [the showcase](http://127.0.0.1:4173/) and your browser’s Network tab.

1. Disable JavaScript and reload [the docs](http://127.0.0.1:4173/docs). Follow a link. The whole article is already in the HTML.
2. Enable JavaScript, filter requests by `.wasm` and open [the playground](http://127.0.0.1:4173/playground). Use both tools. You should see one WASM request.
3. Compare [a server-rendered page](http://127.0.0.1:4173/status) with [a JSON endpoint](http://127.0.0.1:4173/api/health). Both handlers run locally without a Cloudflare account.

The development server adds a live-reload script. Production builds omit it.
Stop the server with Ctrl+C. Restart it after editing Blood or Markdown.

## `STANDALONE SITES`

For a fixed sign-in form with no page JavaScript, follow the
[credentials starter walkthrough](docs/credentials.md). Run
`edda-web new login --credentials` to generate the form and its policy.
You supply the native authentication backend.

In the same shell, create a project alongside the framework checkout.
The starter includes a home page and a health API.

```sh
cd ..
edda-web new field-guide
cd field-guide
```

### `ADD A BUTTON AND VERIFY THE BUDGET`

In `site.blood`, replace the paragraph in `home_document()` with these two
children of `main_el`. Keep the heading.

```blood
edda_dom.button_action(
    [edda_dom.attr("aria-controls", "kit"), edda_dom.attr("aria-expanded", "false")],
    .ToggleAttr { target_id: "kit", attr: "hidden" },
    [edda_dom.text("Packing list")],
),
edda_dom.p([edda_dom.attr("id", "kit"), edda_dom.attr("hidden", "")],
    [edda_dom.text("Compass, paper map, chocolate.")]),
```

Run `edda-web verify`. The expected result is a `tier_mismatch` error.
The home page declares Tier 0 (HTML only). The button requires the
Tier 1 JavaScript module.

Change `.Tier0` to `.Tier1` for `/` in both files. Keep `/api/health` at Tier 0.

- In `site.blood`, change `expected_tier` on the home route.
- In `runner/runner.blood`, change the second argument of `BuildPageInput.new`.

```sh
edda-web verify
edda-web build --target static --out-dir public
```

Check the home page in the build report. The button adds 1,045 B of JavaScript.

```text
ROUTE                     TIER       HTML RAW   HTML BR     JS BR    WASM BR
/                         Tier1         778 B     315 B   1,045 B        0 B
```

Run `edda-web dev --port 4173` and click **Packing list** on the
[home page](http://127.0.0.1:4173/). Stop the server with Ctrl+C.

### `CHOOSE A DEPLOYMENT TARGET`

Serve `public/` on a static host for the page alone.
To include the health API, build a Cloudflare Worker from the same project.

```sh
edda-web build --target cloudflare --out-dir cloud/output --worker-name field-guide
```

The build writes files locally and replaces `cloud/wrangler.toml`.
Follow the [deployment guide](docs/deployment.md) to publish them.

Commit the generated project’s `pkg/` directory and
`package.lock` with your source. Run `blood pkg fetch` on fresh checkouts.

## `BUILD WITH EDDA-WEB`

| `PROJECT` | `START HERE` |
| --- | --- |
| **A documentation site** | [Turn Markdown into pages](docs/installation.md#add-a-markdown-page) with HTML, a sitemap and `llms-full.txt` from the same source. |
| **A product page** | [Explore the showcase views](sites/eddacraft_public/pages.blood) and add Tier 1 actions for tabs, disclosures and copy buttons. |
| **An interactive tool** | [Read the island code](sites/eddacraft_islands/islands.blood) and use [keyed rows and browser commands](docs/api.md#keyed-rows-and-browser-commands) for Tier 2 state and effects. |
| **An edge application** | Write [Worker handlers](docs/api.md), connect [KV, D1 or R2](docs/storage.md) and protect selected routes with [Cloudflare Access](docs/access.md). |

You can [add Markdown to an edda-web site](docs/installation.md#add-a-markdown-page)
without installing blodbok. For a searchable manual with navigation and
diagrams, use **blodbok**, a separate generator in private preview.

Both tools render [the same tutorial](docs/portable/first-page.md).
See how to [share an article](docs/interchange.md) or
[rebuild the handbook](docs/handbook.md#rebuild-this-handbook).

## `VERIFICATION`

- **Capabilities.** The six core libraries, site and islands declare
  `caps: []`. Views receive data explicitly. The browser and Worker hosts
  carry out commands returned by your Blood code.
- **Navigation and size.** `edda-web verify` checks links, anchors, runtime
  tiers and payload budgets, then explores the static navigation graph.
  [See what it covers](docs/api.md#verification-limits) and
  [smoke-test the target you ship](docs/deployment.md#smoke-checks).
- **Browser behaviour.** [CI](.github/workflows/ci.yml) exercises keyboard
  navigation, layout and accessibility in Chrome, Firefox and WebKit.
  [Run the browser checks locally](CONTRIBUTING.md#browser-checks).

Treat generated files as public, including
`/_edda/routes.json`, `/_edda/openapi.json`, JSON-LD and the LLM indexes.
Keep private content and drafts out of build inputs.

[First page](docs/portable/first-page.md) · [Upgrade](docs/migration.md) · [Troubleshoot](docs/troubleshooting.md) · [Worker previews](docs/previews.md) · [Agent guide](skills/edda-web/SKILL.md) · [Security](SECURITY.md)

[Apache 2.0](LICENSE) · [Acknowledgements](ACKNOWLEDGEMENTS.md)
