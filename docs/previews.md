# Review an isolated Worker preview

Previews are off by default. A successful [CI run](../.github/workflows/ci.yml)
does not prove a deployment. Open the corresponding **Worker preview** run
and check its summary for the PR number, full commit SHA and public URL.
Use only test data. The page, JavaScript and Worker can all come from the PR.

## Standing showcase preview

The public framework showcase runs in the isolated preview account at
[https://edda-web-preview.anvil-spikes.workers.dev](https://edda-web-preview.anvil-spikes.workers.dev)
with only `ASSETS` bound (no `KV`, `D1`, `R2`, secrets or production zone
routes). Static pages, `/cli` actions, `/playground` WASM islands,
`/status` Edge SSR and `/api/health` return 200; KV-backed evaluation
endpoints return 503 by design.

- **Automated refresh on `main`:** Once the `worker-previews` environment
  below is configured, set the repository variable
  `EDDA_SHOWCASE_PREVIEW_ENABLED` to `true` (and optional environment
  variable `SHOWCASE_WORKER_NAME`, defaulting to `edda-web-preview`).
  The [Showcase preview workflow](../.github/workflows/showcase-preview.yml)
  and [publisher](../.github/scripts/showcase_preview.py) build `main`
  with `--origin "https://${worker}.${PREVIEW_SUBDOMAIN}.workers.dev"`,
  verify that `refs/heads/main` has not moved ahead, upload the bundle
  directly without storage bindings and run anonymous byte-exact, sitemap
  and canonical probes without deleting the standing Worker on transient
  probe errors. Run `python3 -I -B tests/showcase_preview_test.py -v` for
  offline checks.
- **Manual maintainer refresh:** From a clean `main` checkout with
  Wrangler authenticated, stage with the deployment's actual hostname,
  deploy explicitly into the isolated preview account and verify every
  published URL:

  ```sh
  set -euo pipefail
  SITE_URL="https://edda-web-preview.${PREVIEW_SUBDOMAIN}.workers.dev"
  blood build -o target/edda-web
  stage=$(mktemp -d target/showcase-preview.XXXXXXXX)
  ./target/edda-web verify
  ./target/edda-web build --target cloudflare --worker-name edda-web-preview \
    --origin "$SITE_URL" --out-dir "$stage/cloud/output"
  CLOUDFLARE_ACCOUNT_ID="$PREVIEW_ACCOUNT_ID" \
    npx wrangler deploy --config "$stage/cloud/wrangler.toml"
  python3 -I -B scripts/check-deployment.py "$SITE_URL" \
    --static-dir "$stage/cloud/output/static"
  ```

## Enable previews once

1. Use a **separate Cloudflare account** with an existing
   [workers.dev subdomain](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/).
   Reserve it for these previews. Keep production zones, routes, credentials,
   data stores and service bindings out of this account. Create an API token
   with [Account → Workers Scripts → Edit](https://developers.cloudflare.com/workers/authorization/workers/)
   scoped to this account alone.
   The publisher checks the expected subdomain before writing. The operator
   must verify that the account is isolated.
2. In [Settings → Environments](https://github.com/eddacraft/edda-web/settings/environments),
   create `worker-previews`. Under **Deployment branches and tags**, select
   **Selected branches and tags** and allow only the branch `main`, with no
   tags. Require an independent reviewer, prevent self-review and disallow
   administrator bypass. Protect changes to `main` and review workflow and
   publisher changes before merging. Leave previews disabled if the
   [environment protection rules](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
   are unavailable.
3. In that environment, add the secrets `PREVIEW_ACCOUNT_ID` (32 lowercase
   hexadecimal characters) and `PREVIEW_API_TOKEN`, and the variable
   `PREVIEW_SUBDOMAIN` (only the label before `.workers.dev`). Never put
   these credentials in repository or organisation secrets, PRs or logs.
4. Once both workflows are on `main`, set the
   [repository Actions variable](https://github.com/eddacraft/edda-web/settings/variables/actions)
   `EDDA_PREVIEWS_ENABLED` to exactly `true`. Run CI on a new eligible PR.
   Approve only requests from the trusted `Worker preview` workflow on
   `main`. Review the proposed code and its exact SHA before approval.

## What runs

CI checks out the PR head SHA explicitly. It runs the Blood and DOM checks,
builds and verifies the showcase, exercises the generated Worker and an
independent workspace, then runs the publisher tests. There is no Cloudflare
credential or deployment environment in CI. Eligible builds retain the
Worker and static files for three days, named `preview-<sha>-<run_attempt>`.

The [publisher](../.github/workflows/preview.yml) uses GitHub's
[workflow_run and pull_request_target events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run)
from the default branch. Only PR closure uses the latter. All jobs use fresh
GitHub-hosted runners. The publisher checks out only trusted default-branch
logic and restores no CI caches.

Publishing requires a successful, current CI attempt linked to one open,
non-draft PR from this repository to `main`. The head SHA, branch and CI
workflow definition must still match. The author must be a human owner,
member or collaborator with current write or admin access. Forks, bots,
ambiguous associations and stale runs are ineligible. A PR changing
`ci.yml` needs a subsequent eligible run once its workflow is on `main`.
The publisher checks eligibility before requesting the environment, after
approval and again before writing.

The [publisher script](../.github/scripts/preview.py) checks the run,
artifact name and GitHub's SHA-256 digest. It reads the archive in memory
(up to 256 files and 16 MiB), never executing the bundle locally, and
retargets static discovery and canonical URLs to the preview Worker's
actual `workers.dev` hostname. Only `worker.mjs`, `edda_app.wasm` and
static content go to Cloudflare through
[direct upload](https://developers.cloudflare.com/workers/static-assets/direct-upload/).
The trusted metadata supplies only the `ASSETS` binding. It sends `/api/*`
and `/status` to the Worker first. The publisher ignores the project's
Wrangler file and excludes `_headers`. No zone route, custom domain, KV,
D1, R2, service binding or secret is configured. Features that need a store
can return 503 in a preview.

## Verify a live candidate

The URL is `https://edda-web-pr-<number>-<commit-prefix>.<subdomain>.workers.dev`.
The prefix is the first 40 hex characters of the commit ID so the Worker
name fits in a DNS label. CI and artifact selection use the full commit ID.
The publisher makes anonymous HTTPS requests without redirects. It compares
`/` and `/_edda/dom.min.js` with the uploaded bytes, verifies `/sitemap.xml`
entries and `<link rel="canonical">` tags across static and Edge SSR routes,
and expects `/api/health` to return JSON with `status` equal to `ok`. The
publisher waits five seconds between attempts and stops retrying after two
minutes or 25 attempts. A newly assigned Worker can return transient 404s
while its route propagates.

Record the passing CI and publisher run links, commit, URL,
probe results and cleanup evidence. With `PREVIEW_URL` set to the approved
run's URL and the same revision built locally with `--origin "$PREVIEW_URL"`,
run these checks.

```sh
set -euo pipefail
test -n "$PREVIEW_URL" && curl -fsS "$PREVIEW_URL/" | grep -qi '<html' && curl -fsS "$PREVIEW_URL/api/health" | jq -e '.status == "ok"'
python3 -I -B scripts/check-deployment.py "$PREVIEW_URL" --static-dir dist/static
```

A skipped job or missing credential leaves live verification open.
`python3 -I -B tests/preview_test.py -v` exercises policy, upload and
cleanup offline without contacting either service.

## Retry and clean up

* Rerun the publisher for the same successful CI attempt after correcting
  settings or a transient failure. Rerun CI for a missing or expired
  artifact, a newer head or a PR that has become ready for review.
* A new healthy preview replaces earlier Workers for that PR. A failed
  probe or a head change during verification triggers deletion of the
  candidate. The previous healthy SHA can remain available after failed CI.
* Closing or merging the PR queues cleanup through the same protected
  environment. Approve that run too. It rechecks that the PR is closed
  and removes only exact names for its PR number and 40-character prefix. Record
  the run and verify removal in the isolated account.
* If a run was cancelled, access changed or cleanup failed, rerun the
  closure workflow while the PR is closed. For manual recovery, open
  **Workers & Pages** in the isolated account, check the PR number and
  commit prefix against the full SHA in the run, then [delete that Worker](https://developers.cloudflare.com/api/workers/legacy/scripts/methods/delete/).
  Check the Worker list again. Artifact expiry does not remove a Worker.
* To stop deployment, set `EDDA_PREVIEWS_ENABLED` to `false`, cancel
  pending runs and revoke the token. Clean up any remaining previews
  manually. Disable the publisher workflow if needed.
