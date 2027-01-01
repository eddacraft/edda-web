# Upgrade to v0.2.0-rc.1

Work on a copy or a branch. Keep the last working CLI, dependency lock,
configuration, deployment and asset tree together until the candidate has
passed the same site-specific checks. The upgrade does not move any
provider data or migrate a running application.

Start with [the matching SDK](installation.md). Confirm `edda-web --version`
reports `edda-web v0.2.0-rc.1`. Run `blood pkg fetch` in the SDK and
unset any stale `EDDA_WEB_ROOT`. Pick the section that matches your source
tree.

## Upgrade a Blood 0.0.25, 0.0.26 or 0.0.28 checkout

For the development checkout, install Blood 0.0.30 as described in the installation guide. Refresh the
CLI, all seven vendored libraries and the framework files under
`pkg/LICENSE`, `pkg/ACKNOWLEDGEMENTS.md` and `pkg/notices/blood/` together.
Preserve your own application licence. Update the workspace toolchain to
`0.0.30`. Add `source: .Blood` to every `Grant` that covers a Blood
package. Run `blood pkg lock` and review the resolved dependencies.
Rebuild static and Worker targets and repeat the browser checks.
Earlier archives can have the same candidate version. Match the full
revision and compiler in BUILD.txt before using an archive.

## Review draft metadata

Use a TOML boolean for draft. Quoted values now fail parsing. Remove draft
articles from the page list and the public content set before building.
A page carrying draft metadata now fails the build with a `draft_page`
violation. Retire any previously published copies separately.

## A v0.1.0 site with three files

The original starter produced `package.blood`, `site.blood` and
`site_tests.blood`. It lacks the external runner, WASM exports, local
libraries and route table expected by this CLI.

1. Create a fresh site with the same basename in a separate parent
   directory. For an old directory named `field-guide`, run
   `edda-web new field-guide` there. Keep the new workspace, lock,
   dependencies, `edda.toml`, `runner/`, `wasm.blood` and starter tests.
2. Port the old view into `site.blood`. Use the new namespace throughout.
   A one-word project such as `test` now has a `site_test` site namespace
   and a `test_runner` runner. Keep the generated `routes()`. Register
   additional pages in the [table and bundle](api.md#add-a-static-page).
3. Keep the starter's GET and HEAD checks. Port the old handler a route at
   a time. The synchronous WASM adapter expects a function without an
   unsatisfied effect row. If you need to exercise the old handler locally,
   rename it to `original_handler` and adapt the call as shown below.
4. Merge the old tests into the new namespace. Both starters include a
   test named `home document renders pure Tier 0 HTML without scripts`.
   Keep one copy or rename the older test. Preserve the checks for
   content, links and API methods you depend on.

```blood
pub fn handle_edge(req: edda_edge.EdgeRequest) -> edda_edge.EdgeResponse {
    if req.path == "/api/health" && req.method != "GET" && req.method != "HEAD" {
        return edda_edge.EdgeResponse.method_not_allowed("GET, HEAD")
    }
    provide { edda_edge.EdgeKv.Memory, edda_edge.EdgeEnv.Empty } {
        let response = original_handler(req)
        if req.path == "/api/health" {
            return response.with_cache_control("no-store")
        }
        move response
    }
}
```

This wrapper has no persistence or host environment values. Keep a
`no-store` policy on health responses when porting the new health test.
For real persistence, implement the [asynchronous KV handler](storage.md#worker-kv)
or [D1 and R2 request flow](storage.md) and configure the required bindings.

## A standalone workspace with edda.toml

The CLI and the runner exchange JSON. A runner using older vendored
libraries can reject the development target with `invalid build options`.
Update both sides together.

1. Generate a fresh site with the same basename in a temporary parent.
   Compare its manifests, runner, WASM entry and tests with your copy.
   Reconcile your custom changes first. Retain the current project name,
   routes, data model and asset policy.
2. Refresh the seven vendored directories under `pkg/` from the new site.
   They are `edda_build`, `edda_content`, `edda_dom`, `edda_edge`,
   `edda_island`, `edda_router` and `edda_verify`. Replace each complete
   framework directory after checking for local edits. Preserve unrelated
   packages. Copying the SDK's raw `pkg/` tree would also bring its
   framework tests into the consumer.
3. Compare `runner/runner.blood` with the new adapter. Keep build receipts
   and response JSON on stdout and write diagnostics to stderr. Handle
   `.Development` in any custom `BuildTarget` match. Update request
   construction for the optional `access` identity when supplying a
   custom host. Public requests have `.None`.
4. Regenerate the lockfile with `blood pkg lock --offline`. If you
   changed dependencies, review the resolution with `blood pkg lock`
   online before committing it.

## Check behaviour before switching

- Build static pages with real static destinations. Replace links to
  Worker-only routes with static alternatives or use the Worker target.
  Verify slash and index forms, query strings, anchors and literal code
  samples. Use one output directory per target and revision. The builder
  does not purge files from older builds.
- Set `island_wasm_entry` to the actual island entry, separate from
  `edge_wasm_entry`. A missing or failed island compile stops the build.
  Confirm hydration and a real event after changing the source.
- Preserve `_headers` or equivalent host settings. Stable JS and WASM URLs
  now revalidate. A visitor with a previous immutable response may keep
  using it until expiry. Test with a returning browser. If affected, use
  a versioned asset URL or a separate origin and update the HTML references
  together. Purging a shared cache cannot invalidate an existing browser
  cache.
- Review public indexes and metadata. Keep protected data out of static
  files. Access is opt-in and requires the [Worker-first configuration](access.md).
  Authentication does not supply application permissions.

From the upgraded site root, use a new stage for every run.

```sh
set -eu
blood pkg lock --offline
blood check --all-errors
blood lint
blood test --engine native
edda-web verify
mkdir -p target
stage=$(mktemp -d target/upgrade.XXXXXXXX)
edda-web build --target cloudflare --out-dir "$stage/cloud/output"
```

For sites supporting static export, also run
`edda-web build --target static --out-dir "$stage/public"` in that shell.
Check `/_edda/routes.json` and `/_edda/openapi.json` for `0.2.0-rc.1`,
then compare user-visible content, APIs and byte budgets with your
baseline. Follow the [deployment checks and rollback procedure](deployment.md).

The migration rehearsal used generated sites from `v0.1.0` and
a later development build, both with a custom text change. Both passed native tests,
verification, static and Cloudflare builds and a local Worker health
request. Existing applications still require their own qualification.
