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

## ZJ-07 offline release protocol

The native commands support one closed profile. Its public ID is `sign-in`.
GET /sign-in serves the exact reviewed `index.html`. POST /submit goes to
a same-origin native receiver. No page JavaScript is allowed. The only
other file is `csp.txt`, the exact policy with its final LF. Both files
must be regular files in a clean, immutable directory.

1. Obtain the full Git revision and the reviewed native receiver binary's
   SHA-256 from trusted build records. Use lowercase hex. Keep both inputs
   independent of the candidate being verified.
2. Before packaging, produce a report from the reviewed directory. Review
   and retain the exact JSON line in protected storage outside the bundle.
3. Obtain a separate host inventory from the operator responsible for
   routing, headers and the receiver. Independently authenticate that
   record. Never derive it from a candidate report.
4. After packaging, use a trusted CLI to verify each newly extracted,
   read-only directory against both records. Reject a failed check or
   missing evidence before publication. Recheck after any later change.

```sh
edda-web secret-release-report "$reviewed" "$revision" "$receiver_sha256" > "$approval"
# At the later verification step, use the preserved approval.
edda-web verify-secret-release "$unpacked" "$revision" "$receiver_sha256" "$approval" "$host"
```

The v1 report binds the revision, receiver digest, request, receiver,
adapter, route ID, JavaScript policy, cache policy and full 256-bit BLAKE3
digests of both files. The host inventory is exactly the following UTF-8
lines with LF terminators, including the final line. Replace angle-bracket
fields with independently established values. Hash the complete policy
file, including its LF.

```text
edda-host-v1
revision=<40 or 64 hex characters>
GET /sign-in
POST /submit
adapter=native
receiver_sha256=<64 hex characters>
csp_blake3=<64 hex characters>
cache=no-store
```

Exit 0 with `sign-in package_verified` confirms an offline match. Exit 1
emits the public ID and a fixed reason code. Missing evidence is unverified
and blocks the gate. Each input file is limited to 4 KiB. The CLI compares
canonical bytes and never executes the application or receiver.

The CLI relies on the caller to supply authenticated evidence and safe,
frozen extraction roots. It does not authenticate a signer, observe a
network, or certify HTTPS, service workers, logging or the deployed host.
Those checks remain with ZJS-007. The SDK installation test uses synthetic
host evidence to test both distributions. It provides no deployment approval.

## Credential starter contract

[Create a closed sign-in project](../credentials.md) with
`edda-web new login --credentials`. The target must be new. The starter
does not permit overwrite or a development server. Ordinary sites retain
their existing JavaScript policies. The credential site has no capabilities.
Its native build runner needs standard output only.

The Blood compiler checks a closed profile. Its only supported combination
is `script: .None`, `receiver: .Native`, `action: .Submit`. There is no
raw script, URL or credential parameter in this interface. The receiver
choice declares a deployment requirement. No receiver is installed.

The CLI accepts the reviewed HTML only, emits its fixed CSP and checks
the two-file inventory with the release verifier. A second build accepts
an identical directory and refuses a changed directory. Verification
never creates a missing bundle. Neither command authenticates an operator
or establishes the behaviour of a deployed host. The ZJ-07 release
protocol and deployment obligations still apply.
