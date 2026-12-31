# Troubleshoot a site

Start in the trusted site root. Record `edda-web --version`,
`blood --version`, the failing command, target and first diagnostic.
Keep access tokens, cookies, request bodies and private content out of
issue reports.

## Installation and builds

| Symptom | What to check |
| --- | --- |
| `GLIBC_… not found` | Compare `getconf GNU_LIBC_VERSION` with `BUILD.txt`. Use the [source build](installation.md#build-from-source) on the target machine. |
| Blood says the cache is inside a checkout | Put `BLOOD_CACHE_DIR` in a writable directory outside the checkout, including any parent Git checkout. Run `blood pkg fetch` from the SDK with that environment, then use it in the site too. |
| `edda-web new` cannot find the starter | Check that `$EDDA_WEB_ROOT` is unset or points to the matching SDK. Keep `bin/edda-web` or `target/edda-web` alongside the SDK tree. Check `cli/edda_web/starter/site.blood.in` and `pkg/`. |
| `new` copied the files but package resolution failed | Populate the same cache with `blood pkg fetch` in the SDK. Enter the partial project and run `blood pkg lock --offline`, then `blood check --all-errors`. If resolving changed dependencies online, run `blood pkg lock` and review the lock. A second `new` will refuse a non-empty directory. |
| `missing edda.toml` | Change to the project root. Check the runner entry in `edda.toml` and its package entry. Only the framework checkout has a built-in showcase. |
| `invalid build options` or a version mismatch | Compare the CLI with `_edda/routes.json`. Follow [the workspace upgrade](migration.md#a-standalone-workspace-with-eddatoml) to refresh the seven packages and runner together. |
| `expected a JSON build receipt on stdout` or HTTP 502 in dev | Check the runner's exit status, timeout and stderr. Keep stdout exclusively for the receipt or encoded response. Use the generated [adapter](../cli/edda_web/starter/runner/runner.blood.in) as a reference. |
| Missing Brotli, compiler or linker | Check `command -v blood clang wasm-ld brotli`. Verify [tool versions and paths](installation.md#prepare-the-toolchain). For direct compiler calls, export `BLOOD_WASM_LD` when lld is keg-only. |
| Blood says another build superseded the source | Stop overlapping compiler jobs in this workspace. Retry the failed command after the other build exits or use independent checkouts. |

For an island compile failure, run the entry directly from its owning
workspace. This command is for the framework showcase.

```sh
blood build eddacraft_islands.island_root --emit cdylib --target wasm32-unknown --opt z --lto full -o target/island_cohort.wasm
```

Check that the module exports `edda_island_open`, `edda_island_hydrate`,
`edda_island_event`, `edda_island_flush` and `edda_island_close`.
The application Worker entry cannot serve as an island entry.

## Links and payloads

- Rebuild to a **fresh output directory**. A build can leave partial
  files on error or retain files from an old route. Keep each target's
  output separate. Do not deploy a failed directory.
- For `output_collision`, check the route and file in the diagnostic.
  The home page and `/index.html` write the same file. Keep one declaration
  and link to it from both places. If a custom JSON-LD URL conflicts with
  a generated script, index or another page's metadata, give the document
  a distinct URL such as `/_edda/ld/intro.jsonld`. Rebuild and follow the
  page's JSON-LD link to confirm it leads to the expected document.
- Run `edda-web verify` and then build the intended target. A link that
  reaches an Edge GET handler in dev can fail in a static build. Check
  the referring page's directory, route method, actual heading ID and
  fragment encoding. Open both the canonical path and the directory URL.
- For a tier mismatch, compare the declared tier to actions and islands in
  the document tree. Inspect the emitted HTML, not the dev server's
  injected reload script. Recheck raw and Brotli sizes against
  [the budgets](../BENCHMARKS.md#transferred-code-and-styles).
- If a page appears stale, restart the development server after source
  changes. On a host inspect the response body, MIME type and cache
  headers for each module and stylesheet. An old immutable response can
  survive a deployment. Follow [the cache guidance](migration.md#check-behaviour-before-switching).

## Browser and Worker failures

| Symptom | Next check |
| --- | --- |
| A button does nothing | Check the console, delegated action attributes, unique target IDs and matching runtime. For clipboard actions check the browser's clipboard permission and use a secure context or loopback. |
| An island stays static | Check its trigger, module name, props, WASM URL and `application/wasm` response. Exercise the visibility or interaction trigger. After a transient failure, reload or call `installIslands(document)` again. Call `closeIsland(root)` before removing a mounted island. |
| State updates reach the wrong row | Use unique, stable keys within one parent. Keep command IDs distinct for overlapping operations and register replies on each render. See [keyed rows](api.md#keyed-rows-and-browser-commands). |
| Sandboxed Chrome cannot launch | Set `CHROME_BIN` to an installed executable and run as an unprivileged user on a host supporting the Chrome sandbox. Run `npm ci --prefix tests --ignore-scripts` from the checkout for browser tests. |
| HTTP 400 or 413 on a Worker request | Check the path and body. The default host accepts UTF-8 request bodies up to 1,048,576 bytes. R2 has a separate 65,536-byte object limit. |
| HTTP 401 or 503 on a protected route | Check [Access configuration and claims](access.md#check-a-deployment). Keep the policy and Worker-first routing enabled while diagnosing. |
| HTTP 503 on storage operations | Confirm the target has the correct `KV`, `DB` or `BUCKET` binding and review [storage failures](storage.md). Inspect the last successful write before retrying. Isolated previews have no data bindings. |
| No PR URL after green CI | Check [preview eligibility, approval and cleanup](previews.md). Missing configuration or an ineligible run can skip publishing. |

For a failed staged deployment, keep traffic on the last known good
version and follow [rollback](deployment.md#rollback).
