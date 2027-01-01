# Secret boundaries and JavaScript policy

Design under accepted ADR-001 • 1 January 2027 • [Decision](../decisions/001-zero-js.md) • [Plan](https://github.com/eddacraft/edda-web/blob/main/plans/modules/secret.aps.md)

## Obligations agreed before the run

Only synthetic values may enter these experiments. Each lane stands alone.
A missing control or a skipped test leaves its obligation open.

| ID | Required observation | Counterexample or limit |
| --- | --- | --- |
| ZJ-01 | A restricted module has zero imports and only two functions. Closing a live handle succeeds once. | Reject zero, altered and stale handles. Check whether IDs repeat between instances. |
| ZJ-02 | All 64 bytes at the known allocation are zero after normal close under size optimisation and full LTO. | A build without the wipe must retain the last 60 bytes. Observation requires stock exports. |
| ZJ-03 | A fresh browser loads a script-free form with the exact CSP, then sends native same-origin POST. | Wrong input gets 403, encoded marker gets 200. Reject unexpected requests or echoes. |
| ZJ-04 | Accept the exact rendered document, headers policy fixture and inventory. | Reject all 15 existing mutations with fixed diagnostics, including hydration and extra files. |
| ZJ-05 | Wipe the whole owned JS allocation on return, synchronous throw and asynchronous rejection. | Retained aliases see zeros. An independent copy survives. A transferred allocation must report failed cleanup. |

## Target contract for production

A **browser-only** assertion covers application code delivered to a specific
origin and route. An **end-to-end** assertion additionally covers every
application adapter to a named receiver, including edge and error paths.
Neither asserts absence from browser internals, extensions, OS memory, backups
or a compromised host. Trust the reviewed build, delivery system and receiver.
No route earns either assertion from its tier alone.

### JavaScript policy

| Mode | Permitted execution |
| --- | --- |
| none | No application script, inline handlers, hydration or browser WASM bootstrap |
| runtime | Only pinned generated host assets for the declared tier |
| explicit | Runtime plus named, versioned integrations with reviewed asset hashes and declared capabilities |
| unrestricted | Opt-in legacy integration. No constrained JS claim |

For new sites default to runtime. For existing sites without a declaration
report the observed inventory as unclassified until migrated. A site sets the
ceiling. Routes can only narrow it. A Tier 0 route always requires none.
Reject conflicting declarations, unknown modes or unresolved dependencies.
A byte budget applies independently to all allowed assets. Do not exempt
third-party code. Deny dynamic code, inline script and untracked loaders in
constrained profiles. Isolate untrusted integrations on a separate origin
with sandbox restrictions and a narrow message contract.

### Data and host boundaries

- Public routes may render public values. Handles-only routes may request
  named operations with opaque identifiers. Bind authority to principal,
  instance, purpose and lifetime. Check permission on each call, reject stale
  references and revoke on close or failure. Never accept a handle alone.
- Sensitive entry requires none, a dedicated HTTPS origin with no controlling
  service worker, a fixed same-origin native POST target, no redirects, no
  caching, no opener access and the [closed CSP](../../tests/secret-boundary/site/csp.txt).
  Enforce origin and CSRF checks, content type and size at the receiver.
  Return fixed errors. Keep raw data out of URLs, hydration, logs, analytics,
  tracing, generated indexes, cached responses and error pages.
- An end-to-end declaration requires a verified native path. The current
  Worker JSON adapter cannot qualify. Unknown proxies, body capture or
  missing delivery evidence leave the declaration unverified.
- Private modules must use a reviewed build with private, unshared memory,
  checked signatures, explicit public results and no raw pointer or byte
  exports. Reject unapproved imports. Inspect final binaries. Require wipe
  on normal and recoverable exits. On trap discard the instance and invalidate
  all handles. Claim no trap-time erasure. Do not ship the fixture rewriter.
- Optional JS cleanup owns a fresh fixed-size allocation. Trusted borrowers
  must settle, avoid copies and transfers, and never retain views. Wipe the
  entire allocation in finally. Surface cleanup failure. Exclude strings,
  detached buffers, unresolved work, abrupt termination and engine copies
  from any erasure promise. Do not classify JS cleanup as zero-JS.

### Acceptance gates beyond the lab

| ID | Evidence required |
| --- | --- |
| ZJ-06 | Test all four modes, inheritance, unknown assets, inline handlers, budget excess and legacy migration against the final bundle. |
| ZJ-07 | Bind the declared route, receiver, asset digests, policy and build revision to a report. Reject any discrepancy after packaging. Emit only stable reason codes and public route IDs. |
| ZJ-08 | Exercise HTTPS success and failure on Chromium, Firefox and WebKit. Verify delivered headers, origin isolation, service worker absence, CSRF rejection and synthetic marker absence in telemetry and outputs. |
| ZJ-09 | Demonstrate internal secret creation, restricted compiler output, typed ABI, cross-instance denial and trap containment before considering private modules. |

Report each claim independently as verified, failed or unverified. A required
claim must block release on failure or missing evidence. Reverify after any
change to the bundle, route, host configuration or receiver.
