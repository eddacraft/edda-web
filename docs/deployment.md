# Deploy a static site or a Cloudflare Worker

Choose the target by what has to happen when a visitor makes a request.
Both targets support browser islands. The edda-web CLI builds local files.
Publishing needs a separate, authorised deployment.

| Choose | When you need | Files to deliver |
| --- | --- | --- |
| [Static host](#static-host) | Public, prebuilt HTML, CSS and browser assets | Contents of the static build directory |
| [Cloudflare Worker](#cloudflare-worker) | Dynamic HTML, APIs, Worker storage or Access | Worker module, server WASM, static assets and reviewed configuration together |

## Preflight

Start at the root of the trusted site with the [toolchain installed](installation.md)
and dependencies fetched. Review `edda.toml` and the native runner before
executing them. Check the route table's origin, document canonical URLs,
public metadata and any `access_paths`. Replace the starter's
`https://example.com` before release.

Run the commands in one Bash session and keep `stage` for the chosen target.

```sh
set -eu
edda-web --version
blood check --all-errors
blood lint
blood test --engine native
edda-web verify
mkdir -p target
stage=$(mktemp -d target/release.XXXXXXXX)
printf 'Staging in %s\n' "$stage"
```

Expect `edda-web v0.2.0-rc.1` for this release candidate, successful tests
and a navigation proof with zero violations. `verify` performs its own
development build. Run the target build below even when verification
passes.

**Use a fresh staging directory.** Builds write files in place without
cleaning old ones. Reusing a Worker directory for a static build can leave
server files in the public tree. A failed build can leave partial output.
Keep the previous working bundle and settings available for rollback.

## Static host

Pass `--origin` (or `EDDA_ORIGIN`) whenever the deployment hostname
differs from the default origin in `RouteTable.new`.

```sh
edda-web build --target static --origin https://guide.example.net \
  --out-dir "$stage/public"
root="$stage/public"
test -s "$root/index.html"
test -s "$root/_edda/routes.json"
test -s "$root/_edda/openapi.json"
```

With the default output directory, the home page is `dist/index.html`.
Serve the contents of `$root` at the origin's root. Support directory
indexes so `/docs/start` can resolve to `docs/start/index.html`. Configure
the host to return a real 404 on missing paths. If you supply a custom
`404.html`, check the status as well as the page.

OpenAPI `paths` is empty for static builds. The starter's `/api/health` has
no handler on this target. A link to an Edge-only destination will fail
the build. Add a static alternative or change the target. The showcase
includes a static explanation at `/status`. A non-empty `access_paths`
policy prevents static export.

## Cloudflare Worker

Use an explicit Worker name and deployment origin for the intended
environment. This example builds an isolated candidate locally.

```sh
edda-web build --target cloudflare --worker-name field-guide-test \
  --origin https://field-guide-test.example-sub.workers.dev \
  --out-dir "$stage/cloud/output"
root="$stage/cloud/output/static"
test -s "$root/index.html"
test -s "$stage/cloud/output/worker.mjs"
test -s "$stage/cloud/output/edda_app.wasm"
cat "$stage/cloud/wrangler.toml"
```

The default target is `cloudflare` and the default output is `dist/`.
**The build writes or replaces `wrangler.toml` one directory above the
output**, in the site root for `dist/`. Paths in the generated file are
relative to that file. Keep environment settings separately. Reapply and
review them for each deployment.

| Setting | Check before upload |
| --- | --- |
| `name` | Without an override, `field_guide_runner.main` gives `field-guide`. The showcase defaults to `eddacraft-web`. Check the target account, Worker and hostnames independently. |
| `main` | `output/worker.mjs` in this example. Keep the imported `edda_app.wasm` beside it and outside the public assets. |
| `compatibility_date` | The CLI emits `2026-12-28`. Confirm the target accepts it. Access-protected Workers need `2026-12-22` or later, or the `fetch_redirect_error` flag, because the certs fetch uses `redirect: "error"`. |
| `[assets]` | `directory = "./output/static"`, `binding = "ASSETS"`, `html_handling = "drop-trailing-slash"` and `not_found_handling = "none"`. Check that a static file cannot mask a dynamic path. |
| `[observability]` and `[observability.traces]` | Both enabled with `head_sampling_rate = 1.0`. Review log content, retention, sampling and expected costs. |

The generated config supplies the asset binding. Configure only the
additional services the handler uses.

- For [Worker KV](storage.md#worker-kv), bind `KV`. The showcase's
  evaluation POST and stats GET return 503 without it. Health and status
  can still work.
- For [D1 and R2](storage.md), bind `DB` and `BUCKET` as required and
  check the schema and object limits. Test writes only in an authorised
  environment with disposable data.
- For [Access](access.md), keep `run_worker_first = true`, set
  `ACCESS_ISSUER` and `ACCESS_AUD` in the target environment and check
  the policy on every hostname. Keep the asset directory private.
  `dev` refuses local serving for a protected site. The ordinary
  [PR preview](previews.md) uses its own routing and bindings and cannot
  qualify a protected site.

## Check the staged files

Review the [generated indexes](api.md#inspect-the-build), including
`llms-full.txt`, JSON-LD and OpenAPI. Look for private content, missing
routes and incorrect origins. Check every required file before upload.

```sh
for file in llms.txt llms-full.txt sitemap.xml robots.txt _edda/routes.json \
            _edda/openapi.json _edda/dom.min.js _edda/island.min.js _headers
do
  test -s "$root/$file"
done
cat "$root/_headers"
```

Keep the generated header rules or translate them into equivalent host
settings. Check the **served** headers too.

| Asset | Expected behaviour |
| --- | --- |
| `/assets/site.<hash>.css` | Immutable for one year. The name tracks CSS content. |
| `/assets/site.css` | Revalidate with `no-cache` for dynamic HTML. Static-only builds omit this alias. |
| `/_edda/dom.min.js`, `/_edda/island.min.js` | JavaScript MIME type and `no-cache` |
| `/_edda/islands/*.wasm` | `application/wasm` and `no-cache`. The URL tracks the module names and can stay the same when code changes. |
| `/llms.txt`, `/llms-full.txt` | Plain text with a five-minute public cache lifetime on public paths |

## Smoke checks

After approval for an isolated test deployment, publish the selected files
with your host's deployment process. For a Worker, use the reviewed Wrangler
configuration from this build and its matching bundle. Keep credentials
in the deployment environment. Record the revision, host, deployment ID
and target before testing.

For a public home page with unchanged asset bytes, set `SITE_URL` to the
approved origin without a trailing slash. Use the same `root` as above.
These read-only checks use Python 3, Bash, curl and cmp to confirm every
`/sitemap.xml` `<loc>` URL, `<link rel="canonical">`, JSON-LD document,
discovery file and dynamic Edge route against the deployed hostname. A
redirect, server error or byte difference needs investigation.

```bash
set -euo pipefail
: "${SITE_URL:?Set the approved test origin}"
: "${stage:?Use the staging directory from preflight}"
: "${root:?Use the asset root from the target build}"
python3 -I -B scripts/check-deployment.py "$SITE_URL" --static-dir "$root"
for path in / /_edda/dom.min.js /_edda/routes.json
do
  file=${path#/}
  http_code=$(curl -sS --max-time 15 -o "$stage/response" -w '%{http_code}' "$SITE_URL$path")
  test "$http_code" = 200
  cmp "$stage/response" "$root/${file:-index.html}"
done
```

1. Open a nested route, follow a cross-page fragment and check a missing
   URL. Inspect CSS, JavaScript and WASM requests in the browser. Repeat
   with a warm cache. Exercise the controls and islands your site uses.
2. For the starter Worker, GET `/api/health` should return 200 and JSON
   `{"status":"ok"}`. On the static starter expect a missing path. For
   dynamic pages check the rendered HTML, stylesheet, cache policy and a
   known error response.
3. Run the [Access checks](access.md#check-a-deployment) and
   [storage checks](storage.md#run-the-isolated-example) that apply.
   Confirm both allowed and denied outcomes. Keep credentials, identity
   tokens and personal data out of the evidence.

## Sign-off

Keep the build receipt, revision, artifact checksums, configuration review
and smoke results together. Record skipped checks and unresolved failures.
Local tests demonstrate local behaviour. An isolated deployment qualifies
only its own routes, bindings and environment. Obtain the service owner's
approval for the production target, cost and rollback plan before release.
Repeat the authorised read-only checks on that target and record acceptance
separately. Remove temporary deployments and data when testing ends.

## Rollback

Stop promotion on a failed check. If traffic has switched, restore the
previous static tree and headers or redeploy the previous Worker, server
WASM, assets and matching settings together. Keep Access active. Recheck
the affected URL, health and cache behaviour with a returning browser.
Rolling back code leaves storage writes in place. Reconcile any partial
writes and schema changes with the data owner before retrying.
