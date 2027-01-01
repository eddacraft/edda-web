# Parallel verification record

Baseline PR 4, 2a3f70d. Only synthetic fixtures.

- ZJ-06. Before changes the build has no route ceiling. A Tier 1 page with an inline event still passes the existing script count. Require a failing control before enforcement. Check generated none, runtime, explicit and unrestricted pages, legacy inventory, inheritance, no widening, unknown mode, changed dependency, byte budget, inline code and unexpected scripts. Keep the budget independent of mode.
- ZJ-09. Stock Blood exports memory and runtime helpers. Compare an unmodified link with a narrower link using the same sources. Require an exact typed ABI and no accessible memory or imports. Test internally generated synthetic bytes, stale and foreign references, normal close and instance retirement on trap. Keep the item blocked if the compiler cannot provide that ABI. No binary rewriting, trap wipe or production claim.

## Results on 1 January 2027

Linux x86-64, Blood 0.0.30 (b47e811c), Clang 19.1.7, wasm-ld 23.1.5,
Brotli 1.1.0 and Node 24.24.0. Use a clean checkout, fetch locked packages
and make the compiler and linker available as in the [lab](README.md).

### ZJS-005 — passing for generated static pages

Run `blood test pkg/edda_build -k "JS policy" --engine native --offline`.
Require five tests executed and zero skipped. The first control failed before
enforcement. The final suite checks both outcomes against the same markup.

| Fixture | Observed |
| --- | --- |
| Baseline | Legacy receipt unclassified, inline event retained. Runtime rejects that document. |
| Modes and budget | Tier 0 inherits none. Tier 1 accepts runtime, pinned explicit and unrestricted. A route may narrow. Missing asset rejected. Extra script bytes charged in both integration modes. |
| Invalid declarations | Unknown site and route, wider route, tier conflict, stale pin, loader, script element and inline handler rejected. |
| None | Two generated pages, zero script tags and zero loaded JS bytes. |
| Tier 2 | Two routes share one cohort. Only the explicit route loads and pays for the integration. |

The standalone workspace check also exercises starter rejection and an
older runner with raw markup. See [scope and limitations](../../docs/api.md#optional-javascript-policy-for-generated-pages).
These results do not establish the policy of any deployed origin.

### ZJS-008 — research run complete, ZJ-09 blocked

Run `node tests/secret-boundary/lifecycle.mjs`. Both builds use the same
source and optimisation (size and full LTO). The second invokes the real
linker without the explicit memory and constructor export flags. Neither
module undergoes export-section rewriting. The fault function is test-only.

| Observation | Stock | Narrower link |
| --- | --- | --- |
| Imports | 0 | 0 |
| Total exports including the three test functions | 8 | 7 |
| Extra exports | Memory, constructor, allocation, free, trap pointer | Memory, allocation, free, trap pointer |
| Typed open, close, fault and wrong-signature control | Pass | Pass |
| Foreign and stale host token rejection | Pass | Pass |
| Trap retires the session while its sibling remains usable | Pass | Pass |

Exit 2 correctly prevents acceptance. A trusted host maps opaque objects to
instance-local IDs. Direct module calls do not inherit that isolation.
The fixture constructs deterministic bytes internally. No random key or
cryptographic operation is involved. Discarding an instance does not prove
memory erasure. The separate normal-close wipe control remains necessary.

Request a supported Blood link profile with private unshared memory,
no runtime helper exports and an exact typed function allowlist. Repeat
the test with the candidate profile and independently inspect memory
declarations before considering use. Keep ordinary island builds unchanged.

## ZJ-07 — package acceptance criteria (2 January 2027)

Baseline d099838. The existing CLI has no detached release gate. The
reference is the exact two-file sign-in profile, independently compared
with the rendered Blood form by the native test. Trust the caller's clean
staging directory, checked-out revision, reviewed report and a separate
host inventory. No live deployment is authorised.

| ID | Required result |
| --- | --- |
| 07-A | A clean archive round trip preserves a deterministic report with revision, public route, POST receiver identity, JS policy and both full asset digests. |
| 07-B | Reject changed document or CSP, missing files, extra entries, links and invalid encoding. Recompute after unpacking. |
| 07-C | Reject a stale revision, stale receiver identity, altered or missing approval and noncanonical report. |
| 07-D | Reject missing host evidence, mismatched route, method, target, policy, revision, digest or JS adapter. |
| 07-E | No failure echoes filenames, document content, unexpected arguments or host data. Exit nonzero. Success covers only packaged output. |

### ZJ-07 results

Run `bash tests/secret-boundary/release.sh` from a Git checkout with the
locked dependencies. The original CLI rejected the report command. The
new CLI passed the reference round trip with both 40- and 64-character
revision inputs. The independent fixture pins use full BLAKE3 digests.
All 36 controls require exit 1, empty stdout and the exact public diagnostic.

| Control group | Cases |
| --- | ---: |
| Changed, malformed, oversized or missing files, extra file and symlink | 9 |
| Stale or invalid external revision and receiver digest | 4 |
| Every report field, trailing data and missing approval | 13 |
| Each host field and missing inventory | 9 |
| Invalid command arity | 1 |

The source and SDK archives are checked again by `scripts/check-install.sh`
with the packaged binary. The [release protocol](../../docs/specs/zero-js.md#zj-07-offline-release-protocol)
defines which records a real release must supply separately.
