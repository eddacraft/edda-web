# v0.2.0 release readiness

**GO for controlled Linux x86-64 trials of v0.2.0-rc.1.** Use a separate
documentation site, marketing page or interactive application with
synthetic data. **NO-GO for v0.2.0 release, authenticated portal adoption
and organisation-wide production use.** The protected preview workflow
and a real Access user session still need operator acceptance.

Pre-launch testing on Blood 0.0.28 passed 96 native tests with no skips,
90 browser layout and axe checks across Chrome, Firefox and WebKit,
handbook and preview checks, and clean SDK and source archive installation.
For a specific revision, review the [CI results](https://github.com/eddacraft/edda-web/actions/workflows/ci.yml)
and match the commit in `BUILD.txt` to the archive you evaluate.

## Adoption by use case

| Use case | What works | Check before adoption |
| --- | --- | --- |
| Documentation | A standalone runner reads Markdown, emits static HTML, JSON-LD, sitemap and both LLM indexes. The verifier checks links and anchors. | Try [the three-page guide](installation.md#add-a-markdown-page). Check nested paths on the chosen host. Use trusted input and omit private or unpublished material from every build collection. |
| Marketing | The showcase serves Tier 0 HTML with shared hashed CSS. A Tier 1 page adds keyboard tabs, a disclosure and clipboard feedback. | Replace example origins and metadata, check content in the target browsers and verify public headers and redirects. An action such as a form submission needs a real endpoint. |
| Authenticated portals | The generated Worker checks a signed Access assertion before protected handlers and assets. Local tests cover denial, recovery, isolation and key rotation. | **Hold adoption** until the operator test below succeeds. Authorise each data operation in the application and check all hostnames. The integration expects a user subject. |
| Interactive applications | Two WASM islands adopt server HTML, dispatch independent updates and dispose of pending work. Browser commands cover fetch, timers and history. KV, D1 and R2 use asynchronous host operations. | Try the actual interactions and data volumes. Check the browser matrix and real service errors. There is no atomic cross-service transaction or guarantee of an atomic KV counter. |

## Framework contract

- The CLI and native runner are Blood programs. The six core packages,
  showcase site and islands declare empty capability lists. The native
  path builds a fresh consumer with Node, npm, npx and Bun blocked.
  Browser and Worker modules have no WASM host imports.
- Run [the browser suite](../CONTRIBUTING.md#browser-checks) and inspect
  [measured bytes](../BENCHMARKS.md). Tier budgets are unchanged. The
  current loader has only 32 raw bytes of headroom. Chrome, Firefox
  and WebKit tests include keyboard navigation, axe and one download
  for two islands. Check real assistive technology, Safari and mobile
  hardware separately.
- Run [the clean installation](installation.md), then build the intended
  [deployment target](deployment.md). The native development server and
  local provider doubles cannot establish provider configuration, network
  latency or live identity policy. Rebuild stable assets and check a
  returning visitor's cache as described in [migration](migration.md).
- The default host accepts text request bodies up to 1 MiB. The R2 API
  handles binary objects up to 64 KiB including empty objects. D1 materialises
  results. Apply bounds to SQL queries. Review [the storage contract](storage.md)
  for partial writes, numeric limits and cleanup.

## Live observations and outstanding checks

Real KV, D1 and R2 operations succeeded with synthetic data. A generated
Worker on Cloudflare accepted a fixture assertion using Web Crypto. A
separate Worker with actual assets denied a protected page and its aliases
when Access configuration was absent. The manual preview rehearsal
matched the checked homepage and JS bytes and passed the health probe.
Resources created by those rehearsals were removed.

### Hosted preview

The [publisher](previews.md#enable-previews-once) needs a protected
`worker-previews` environment on `main`, independent approval, the
dedicated account's `PREVIEW_ACCOUNT_ID` and `PREVIEW_API_TOKEN` secrets,
and `PREVIEW_SUBDOMAIN`. Only after configuration should an operator
enable the repository variable `EDDA_PREVIEWS_ENABLED=true`.

The URL is public. Use only synthetic data. Approval controls deployment.
Use a new eligible same-repository PR with the CI workflow unchanged.
Record the successful check and publisher run links, full SHA, URL,
byte-matched homepage and JS, and healthy API. Close the PR after review,
approve cleanup and verify the temporary Worker is absent. Record the
evidence with the PR. A skipped job leaves this check open.

### Access user session

The isolated account had no enabled Access organisation. An operator
must supply an existing isolated application and a covered test hostname.
Configure `ACCESS_ISSUER` and `ACCESS_AUD` and retain Worker-first
routing. Follow [the sign-in procedure](access.md#check-a-deployment)
with a real key service, allowed and disallowed users and sign-out.
Check protected assets, handler identity, anonymous denial and absence of
protected storage operations after denial. Preserve only redacted evidence.

## Decision after the checks

Review both records with an independent reviewer and rerun the checks on
the intended commit. Select the Linux SDK or source archive by its exact
revision and checksum. The artifact is unsigned. Publishing a release
and moving production traffic require separate authorisation.

Defer a CMS, alternate deployment providers, a client-side application
router and larger file protocols until a consumer demonstrates a need.
They are outside the current framework contract.
