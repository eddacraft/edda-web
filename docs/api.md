# edda-web API reference

Use the CLI to select a site and build target. Use Blood to define the
routes, documents, interactive controls and request handlers. Start with a
[standalone site](../README.md#standalone-sites) or inspect the
[Markdown example](examples/guide-site/).

## Commands

Run these commands in a **trusted workspace**. From the site root, `build`,
`dev` and `verify` compile and execute the native runner in `edda.toml` with
your user privileges. In the framework root they use the bundled showcase
when there is no manifest.

| Command | Behaviour and defaults |
| --- | --- |
| `edda-web help` | Show usage. No arguments, `--help` and `-h` also work. |
| `edda-web --version` | Print `edda-web v0.2.0-rc.1` for this release candidate. |
| `edda-web secret-release-report DIR REV RECEIVER_SHA256` | Emit a deterministic review record for the [closed sign-in profile](specs/zero-js.md#zj-07-offline-release-protocol). |
| `edda-web verify-secret-release DIR REV RECEIVER_SHA256 APPROVAL HOST` | Verify freshly unpacked output against independent approval and host records. Does not run a site adapter. |
| `edda-web new DIR [--force]` | Copy the starter and seven library packages into a new or empty directory, then run `blood pkg lock --offline` automatically. If the cache is cold, run `blood pkg lock` in the new directory. Empty names, `.`, `..` and the current directory are refused. A non-empty target is refused unless `--force` is passed. |
| `edda-web build [--target cloudflare\|static] [--out-dir DIR] [--worker-name NAME] [--origin URL]` | Default to `cloudflare` and `dist`. Write files, check the build and print a receipt. `--origin URL` (or `EDDA_ORIGIN` when `--origin` is omitted) overrides the site's `http(s)://host[:port]` origin across canonical tags, JSON-LD, `sitemap.xml`, `robots.txt`, LLM indexes, `routes.json` and `openapi.json`. See [deployment](deployment.md) for output paths and replacement rules. |
| `edda-web verify [--out-dir DIR]` | Rebuild in development mode, check the result and explore the navigation graph. Use a temporary directory under `target/` by default. An explicit directory keeps the files directly in `DIR`. |
| `edda-web dev [--port PORT] [--out-dir DIR]` | Build into `DIR/static/` and serve on `127.0.0.1`. Defaults are `target/dev-dist` and port `4173`. Valid ports are 1–65535. The previous `DIR/static/` tree is removed first so stale files cannot shadow routes. |

Options with values accept both `--out-dir public` and `--out-dir=public`
syntax. Success returns 0. An invalid option on `build`, `verify` or `dev`,
a compilation failure or a failed build check returns 1 with diagnostics
on stderr. Discard a failed build's output.

Use `EDDA_WEB_ROOT` to locate the starter and libraries for `new` if you
moved the executable. `BLOOD_BIN`, `BLOOD_WASM_LD` and `EDDA_BROTLI_BIN`
select tool paths before the usual `PATH` search. An existing site builds
with its own copy of `pkg/`. Check that copy when the manifest version
differs from the CLI.

## Add a static page

In a project created with `edda-web new field-guide`, `edda.toml` selects
`runner = "field_guide_runner.main"`. Keep the site and island packages at
`caps: []` and `test_caps: []`. The native runner reads files and calls
`edda_build.build_site`. Pass plain values into rendering code. The DOM,
router, content, island, edge and verification libraries declare no host
capabilities.

Add this function to `site.blood`. Use `text` for ordinary strings.
`raw_html`, inline CSS and the `style` and `srcset` attributes take trusted
input. Capability checks do not sanitise content.

```blood
pub fn packing_document() -> edda_dom.Document {
    let body = edda_dom.main_el([], [
        edda_dom.h1([], [edda_dom.text("Packing list")]),
        edda_dom.button_action(
            [edda_dom.attr("aria-controls", "kit"), edda_dom.attr("aria-expanded", "false")],
            .ToggleAttr { target_id: "kit", attr: "hidden" },
            [edda_dom.text("Show or hide equipment")],
        ),
        edda_dom.p([edda_dom.attr("id", "kit"), edda_dom.attr("hidden", "")],
            [edda_dom.text("Pack a compass and a paper map.")]),
    ])
    edda_dom.Document.new("Packing list", "Equipment for the walk.",
        "https://example.com/packing", move body)
}
```

Register the page in `routes()` before `move table`. Give each route a
distinct ID. Use your site's origin in both `RouteTable.new` and the
document's canonical URL.

```blood
assert (try table.add(edda_router.RouteSpec {
    id: "packing", method: .Get, pattern: "/packing", mode: .Static,
    expected_tier: .Tier1, summary: "Packing list", public_index: true,
})).is_ok()
```

In `runner/runner.blood`, replace the `pages` field in `bundle()`. The
builder renders these entries and checks each entry's `expected_tier`.
Keep this value aligned with the route declaration.

```blood
pages: [
    edda_build.BuildPageInput.new("/", .Tier0, field_guide.home_document(), .None),
    edda_build.BuildPageInput.new("/packing", .Tier1, field_guide.packing_document(), .None),
],
```

In `home_document()`, add this link to the children of `main_el`.

```blood
edda_dom.a([edda_dom.attr("href", "/packing")], [edda_dom.text("Packing list")]),
```

Run `edda-web verify`, then `edda-web dev`. Open `http://127.0.0.1:4173/`
and follow **Packing list**. Activate the button twice to show and hide
the equipment and check that `aria-expanded` follows its visibility.
Restart `dev` after editing Blood or Markdown. The server watches the
built static tree. It injects a script that listens on `/_edda/reload`
even on Tier 0 pages. Inspect the built HTML for script counts.

## Match a route

`edda_router.RouteTable.new(origin, site_name, site_tagline)` creates an
empty table. `table.add(spec)` can fail with `EmptyPattern`,
`MissingLeadingSlash`, `InvalidParam` or `DuplicateRoute`. For one method,
`/walks/{id}` and `/walks/{name}/` count as the same pattern.

- Use a concrete GET path for each `.Static` page. The builder does not
  expand parameters into files. Reserve `.EdgeSsr` for dynamic HTML and
  `.EdgeApi` for endpoints served by your handler.
- `table.match_url(method, path)` returns an optional `RouteMatch` with
  `route_id`, `mode` and decoded parameters. It prefers literal paths,
  then parameterised paths, then wildcards. A final `{*rest}` captures one or more
  segments. Use unique ASCII identifier names and `matched.param("rest")`.
- Methods are GET, HEAD, POST, PUT, DELETE, PATCH and OPTIONS. HEAD falls
  back to GET when there is no HEAD match. `table.allowed_methods(path)`
  includes this fallback. The table describes routes. Your handler
  decides how to dispatch them and how to respond to unsupported methods.
- `edda_router.parse_query(req.query)` preserves repeated keys.
  `edda_router.query_get(pairs, "tag")` returns the first value. A literal
  `+` becomes a space in queries and stays a plus sign in path parameters.

### Map a URL to a file

| Route | HTML file | Default JSON-LD URL |
| --- | --- | --- |
| `/` | `index.html` | `/_edda/ld/index.jsonld` |
| `/docs/start` | `docs/start/index.html` | `/_edda/ld/docs__start.jsonld` |
| `/404.html` | `404.html` | `/_edda/ld/404.jsonld` |

Choose paths that yield distinct files under both mappings. For example,
`/docs/start` and `/docs__start` share a default JSON-LD URL. Choose a
different route or give one document a unique `doc.json_ld_url`, such as
`/meta/start.jsonld`.

Before writing files, the builder compares normalised HTML and JSON-LD
paths with each other and with the files it will generate for the target.
These include scripts, styles, island modules, discovery files, headers
and Worker output. A conflict such as `/_edda/routes.json` produces
`output_collision`. Use trusted paths and a fresh directory. The check
compares path names and cannot detect aliases through symbolic links.

During a build, relative `href` and `src` values use the directory of
the declared route. On `/docs/start`, `next?lang=en#top`
becomes `/docs/next?lang=en#top` even when a visitor opens
`/docs/start/index.html`. Fragment-only and query-only links stay local.

## Render Markdown

Use [portable articles](interchange.md) to share a plain H1-first source
with blodbok. The portable parser gets route metadata from the runner.
The following describes the native edda-web TOML convention.

Add `Dep { name: "edda_content", caps: [] }` to the packages that use it
and refresh the lockfile. Read the file in the runner and call
`edda_content.parse_markdown_doc(source)`. It returns a `ContentDoc` with
`meta`, `raw_markdown`, `html_body` and `headings`, or fails with a
`ContentError`. The [example article](examples/guide-site/guide.md)
starts with TOML between `+++` lines.

| Field | Requirement or default |
| --- | --- |
| `title` | Non-empty after trimming |
| `description` | 50–160 characters after trimming |
| `path` | Starts with `/` and excludes whitespace, `?`, `#` and `..` |
| `date` | A valid calendar date in `YYYY-MM-DD` form from 2000 through 2100 |
| `section`, `schema_type` | Default to `docs` and `TechArticle` |
| `draft`, `tags` | Default to `false` and an empty array of strings |

Render trusted `html_body` in a document. Pass `.Some(article.clone())` as
the last `BuildPageInput.new` argument for metadata and heading IDs. Add
the article to `BuildSiteInput.content_docs` for the documentation index
and full text. These are separate inputs. Exclude unpublished material
from both collections before building.

## Choose a browser runtime

`edda_dom.compute_tier(doc.body)` selects the highest tier in the tree.
`edda_dom.render_document(doc)` adds the corresponding scripts. Both
JavaScript files ship in the asset directory, even for an all-static
Tier 0 site.

| Page body | Tier | Browser loads |
| --- | --- | --- |
| Plain elements and text | `.Tier0` | HTML and styles, no framework scripts |
| An element with actions | `.Tier1` | `/_edda/dom.min.js` |
| An island mount | `.Tier2` | `/_edda/island.min.js` including Tier 1 controls, plus one cohort WASM module |

For styles, pass CSS in `BuildSiteInput.css_text`. To build rules in Blood,
create a sheet with `edda_dom.StyleSheet.new()`. Apply the class returned
by `sheet.scope(name, declarations)` with `edda_dom.attr("class", cls)`
and supply `sheet.render()` as the CSS. The builder links a content-hashed
file on every built page.

### Attach an action

Use `edda_dom.button_action(attrs, action, children)` for a single
`edda_dom.Action`. It defaults to `type="button"`. The
[DOM runtime](../js/dom.js) delegates clicks and tab navigation.

| Action | Supply |
| --- | --- |
| `CopyText` | `target_selector` for the source. An unmatched selector is copied literally. Add a `data-edda-feedback` attribute with the ID of a status element for success and failure messages. |
| `ToggleAttr` | `target_id` and `attr`, such as `hidden` in the packing list |
| `SwitchTab` | `group` and `index`. Pair with `data-edda-panel` and `data-edda-panel-idx` on each panel. Set initial roles, selected state and focus order in the HTML. |
| `ToggleTheme` | `storage_key` for the preference. Style the document root's `data-theme` attribute for `light` and `dark`. |
| `ToggleDialog` | `dialog_id` of a dialog to open or close |

### Mount an island

1. Add a dependency on `edda_island` with `caps: []`. Define state, a
   message type, an initialiser that reads JSON props, an update function
   and a function that builds an `edda_island.View<Msg>`. Use the same
   initial view for server rendering and hydration.
2. Return `edda_island.mount_island(module_name, island_id, props_json,
   trigger, view)` in the page body. Give each mount a unique HTML ID and
   keep props public. The helper renders `data-ei` markers so the browser
   can reuse the elements. Choose `.Load`, `.Idle`, `.Visible` or
   `.Interact`. The last starts hydration on pointer entry, focus or
   click. It does not replay that first interaction.
3. Set `island_wasm_entry` to a Blood entry such as
   `eddacraft_islands.island_root` in the [showcase](../sites/eddacraft_islands/islands.blood).
   `edda_island.plan_cohorts` groups pages with the same set of module
   names. The builder compiles the **same supplied entry** for every
   cohort. It must open every mounted module. A missing or failing entry
   stops the build. A successful compile still needs a browser check.
4. The [island runtime](../js/island.js) opens a handle per mount and
   hydrates it. `IslandHost.binding_at(slot)` maps each event to a message.
   Input and change events send the control value, keydown sends the key,
   and click and submit send an empty string. The host updates the view
   and returns EDOP v1 DOM patches. A larger buffer uses the flush export
   to retrieve the same patch.
5. Call `closeIsland(root)` from `/_edda/island.min.js` before removing a
   mount. It cancels pending work and releases the handle. See
   [keyed rows and browser commands](#keyed-rows-and-browser-commands)
   for timers, fetch and navigation. The runtime installs automatically.
   `installIslands(document)` can discover added mounts or retry a failed
   installation. Its promise covers immediate mounts only.

### Keyed rows and browser commands

Use `v.key(row_id)` inside the element builder for a list row. Within one
parent the first occurrence of each key owns its node and event slots.
Reordering uses the EDOP append operation to move that node. A changed tag
or a second occurrence of the same key gets a fresh node. Unkeyed siblings
keep positional matching. Keys stay out of the SSR markup.

Use `v.on_command(id, msg)` on each render that should receive a reply. IDs
are local to an island and must fit in 31 bits. Give concurrent requests
distinct IDs. Emit the operation only on the initiating render so a reply
does not trigger another request. The update function receives the
registered message and a JSON string through the normal event ABI.

| Operation | Reply |
| --- | --- |
| `v.fetch(id, url)` | GET response with `status` and text `body`, or `error` on rejection |
| `v.timer(id, ms)` | `{}` once after the delay. Reusing the ID replaces the timer. |
| `v.cancel_timer(id)` | Cancels that island's pending timer without a reply |
| `v.push_history(id, url)` | `url` after pushState, or `error` on failure |
| `v.on_navigation(id)` | Current `url` on each popstate event |

Call the runtime's `closeIsland(root)` before removing the mount. It cancels
pending work, detaches navigation listeners and closes the WASM handle.
[The test cohort](../tests/command_cohort/cohort.blood) shows the Blood side.
Run `node js/dom_test.mjs` from the framework root with Node 24 and the
Blood toolchain to compile it and test both runtime builds.

## Handle an Edge request

The generated `handle_edge` in `site.blood` checks the path and method.
When adding a route, update the handler as well as the route table.

```blood
pub fn handle_edge(req: edda_edge.EdgeRequest) -> edda_edge.EdgeResponse {
    if req.path != "/api/health" {
        return edda_edge.EdgeResponse.not_found("unknown_path")
    }
    if req.method != "GET" && req.method != "HEAD" {
        return edda_edge.EdgeResponse.method_not_allowed("GET, HEAD")
    }
    edda_edge.EdgeResponse.json(200u16, "{\"status\":\"ok\"}")
        .with_cache_control("no-store")
}
```

The starter tests the handler directly in `site_tests.blood`. Here is a
short version of its method check.

```blood
test "health rejects writes" {
    let reply = handle_edge(edda_edge.EdgeRequest.post_json("/api/health", "{}"))
    assert reply.status == 405u16
    assert reply.header("allow") == .Some("GET, HEAD")
}
```

`EdgeRequest` carries `method`, `url`, `path`, `query`, `headers`, a text
`body` and optional `access`. Use `req.header(name)` for case-insensitive
lookup. Use `EdgeRequest.get(path).with_query(query)` to test a query.
`EdgeResponse.json` takes an already encoded string. Use `std.json.encode`
for structured values. `text`, `html`, `redirect` and `ssr_document` also
take a status. `ssr_document` renders a document with security headers.
Link `/assets/site.css` explicitly for dynamic pages that need the site CSS.

### Connect the host

- The [native runner](../cli/edda_web/starter/runner/runner.blood.in)
  accepts `build` and JSON `BuildOptions` as arguments and writes a JSON
  `BuildReceipt` to stdout. During `dev`, static GET and HEAD requests take
  precedence. Each remaining site request runs a fresh `fetch` process
  with JSON `EdgeRequest` on stdin and JSON `EdgeResponse` on stdout.
  Write diagnostics to stderr. The CLI sets a ten-second timeout and
  returns 502 on runner failure or invalid response JSON. The development
  server forwards only `accept`, `content-type`, `authorization`,
  `user-agent`, `cookie`, `if-none-match` and `x-requested-with`.
- The [starter WASM entry](../cli/edda_web/starter/wasm.blood.in)
  uses synchronous `edda_edge_fetch` with `LastReplyCache`. Keep
  `edda_edge_flush` for encoded replies over 16 KiB. The generated Worker
  limits incoming bodies to 1,048,576 bytes and expects UTF-8. Oversized
  bodies return 413. Invalid UTF-8 returns 400.
- Test injected services with `EdgeKv.Memory`, `EdgeKv.Seeded` or
  `EdgeKv.ReadOnly`, `EdgeEnv.Empty` or `EdgeEnv.FromPairs`, and
  `EdgeClock.Fixed`. The default clock is fixed too. For persistent
  operations use a request handle and the begin, resume, flush and close
  exports described in [Worker KV](storage.md#worker-kv) and
  [D1 and R2](storage.md). Binding a namespace alone leaves the starter
  on its synchronous in-memory path.
- Use `req.access` for [Cloudflare Access](access.md) identity. Enforce
  permissions in the handler. Only trust request envelopes from your host.

For a custom Worker host, `edda_edge.render_worker_mjs_with(config)` takes
a [WorkerConfig](../pkg/edda_edge/cloudflare.blood). Start with
`WorkerConfig.new("./edda_app.wasm")`. The default static prefixes are
`/_edda/` and `/assets/`. The host reserves `x-edda-env-*` headers and
forwards no environment values by default. Use `with_public_env_keys`
only for public strings and `EdgeEnv.RequestOverlay` to read them. These
settings belong to the host generator. The CLI exposes no flags for them.

## Inspect the build

`edda_build.build_site(site, options)` takes a `BuildSiteInput` and
`BuildOptions`. Use `BuildOptions.static_site(dir)`,
`BuildOptions.cloudflare(dir, name)` or `BuildOptions.development(dir)`.

| `BuildSiteInput` field | Value to supply |
| --- | --- |
| `route_table`, `pages` | The route declarations and concrete documents to render |
| `content_docs`, `css_text` | The articles to index and the site stylesheet |
| `island_wasm_entry` | Browser entry symbol, or `""` with no islands |
| `edge_wasm_entry` | Server entry symbol, such as `field_guide.wasm_root`. Required for Cloudflare builds. |
| `access_paths` | Protected prefixes. Defaults to `[]` for a public site. |
| `public_env_keys` | Public Worker environment names forwarded as `x-edda-env-*`. Defaults to `[]`. The showcase sets `EDDA_REGION`. |

The returned `BuildReceipt` includes paths, pages, assets, cohorts,
Worker sizes, `requires_access` and `verification_input`. The CLI prints a
summary. On failure, inspect `BuildError` for the policy, path, missing
tool, compiler diagnostic, Brotli error or verification violations.

### Files for agents and crawlers

| Generated file | Contents |
| --- | --- |
| `/llms.txt` | Non-draft documents grouped by section, plus public pages and public literal GET routes available on the target |
| `/llms-full.txt` | Metadata and raw Markdown for every non-draft entry in `content_docs` |
| `/sitemap.xml`, `/robots.txt` | Deduplicated URLs and dates, plus crawler instructions allowing all paths |
| `/_edda/ld/*.jsonld` | Schema.org metadata linked from each built page. Without article metadata, dates default to the compatibility date. |
| `/_edda/routes.json` | Paths, modes, tiers, HTML files, JSON-LD links and island details. Built pages include HTML byte counts and a BLAKE3 hash prefix. Dynamic entries use declared tiers and have no measured HTML. |
| `/_edda/openapi.json` | OpenAPI 3.1.0 discovery for Edge routes with path parameters and generic 200 responses. Static builds have empty `paths`. |

`public_index: false` suppresses route-based entries in `llms.txt` and
the sitemap. It cannot hide a document in `content_docs` or remove metadata
from the route manifest and OpenAPI. A page with attached article metadata marked
as a draft fails verification before writing files. The builder cannot detect draft
text copied into an unrelated view. Always build into a fresh directory
so previously published files cannot survive a later exclusion.

### Verification limits

`edda_verify.check_full_build` checks the rendered pages, collected links,
static anchors, tiers, asset budgets and five required non-empty files
(`llms.txt`, `llms-full.txt`, sitemap, robots and the route manifest).
Inspect OpenAPI and JSON-LD separately. Raw HTML is limited to 262,144
bytes per page. The verifier requires non-empty browser assets and checks
Brotli sizes below 3,072 bytes for Tier 1 JavaScript, at most 4,096 for
Tier 2 JavaScript and at most 65,536 for each browser WASM module.

`verify` also explores static page links from `/` or the first page. A
dynamic GET pattern can satisfy a link during development. A POST-only
route cannot. A static build needs a real static destination. The proof
does not execute handlers, follow external URLs or exercise browser
events. Run the [browser checks](../CONTRIBUTING.md#browser-checks) and test the
[deployment target](deployment.md#smoke-checks) separately.

## Optional JavaScript policy for generated pages

Set `BuildSiteInput.js_mode` in the trusted Blood runner. New starters use
`"runtime"`. Existing runners that omit it retain their tier checks and show
`unclassified` in the build receipt. To opt in, start with a clean output
directory and run `edda-web verify` and `edda-web build`.

| Ceiling | What the builder accepts |
| --- | --- |
| `none` | Tier 0 structured pages |
| `runtime` | Also the framework runtime selected by the tier |
| `explicit` | Also one reviewed, self-contained module per interactive page |
| `unrestricted` | Legacy markup and unpinned integration code, subject to existing tier checks |

A blank `BuildPageInput.js_mode` inherits the site ceiling. A declared page
may narrow it. Tier 0 automatically narrows to `none` on classified sites.
A declared site also sets a combined Brotli budget per page through
`js_budget` (4,096 bytes by default). This counts the selected framework
runtime plus the generated integration file. Framework limits still apply.

For an explicit integration, set the site ceiling to `"explicit"` and assign
the following to a Tier 1 or Tier 2 page. Supply the reviewed source and a
separately stored pin from `edda_build.blake3_content_hash` over its UTF-8
bytes. Recomputing the expected pin at build time would defeat the check.

```blood
page.integration = .Some(edda_build.JsIntegration {
    name: "theme", version: "1", capabilities: ["dom"],
    source: move source, pin: move reviewed_pin,
})
```

Use structured DOM nodes. Constrained pages reject raw HTML (including
pre-rendered Markdown), custom head links, inline handlers and unsupported
element or attribute names. Convert these inputs before migration. A clean
build still contains shared assets that an individual route never loads.

The check covers files generated for static pages. The native runner and
pinned source must be trusted. Capability names are declarations. Common
loader tokens are rejected conservatively, including inside comments or
strings. This check cannot prove arbitrary JavaScript behaviour. Review
the whole source and isolate untrusted code outside the page. Dynamic
handlers, post-build changes, delivered headers and code loaded at runtime
are outside this check. Unrestricted and unclassified routes have no
complete inventory guarantee. No mode certifies a secret-handling path.
