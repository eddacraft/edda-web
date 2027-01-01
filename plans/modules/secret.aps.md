# Secret boundaries

| ID | Owner | Status |
| --- | --- | --- |
| ZJS | @eddacraft | In Progress |

**Last reviewed:** 2027-01-01

## Purpose

Measure the [specified obligations](../../docs/specs/zero-js.md) independently.
[ADR-001](../../docs/decisions/001-zero-js.md) was accepted on 1 January 2027.
ZJS-005 and ZJS-008 may proceed in parallel. Neither depends on the other.
ZJS-006 and ZJS-007 require separate authorisation.

Before implementation, record the expected outcomes and run the negative
controls against the current baseline. Retain the revision, tool versions,
commands, fixture IDs and observed results per obligation. Require an
executable validation command and a repeat run before completion. Missing or
skipped evidence leaves the corresponding obligation open.

## In Scope

- JavaScript policy implementation and isolated compiler research.
- Synthetic data, isolated builds, browser submission and verification controls.
- [Evidence and reproduction](../../tests/secret-boundary/README.md).

## Out of Scope

- Deployment, production credentials, publishing packages and changes to upstream Blood.

## Work Items

### ZJS-001: Private module
- **Status:** Complete: 2027-01-01
- **Intent:** Determine what a restricted host interface and explicit wipe guarantee.
- **Expected Outcome:** ZJ-01 and ZJ-02 distinguish stock exports, restricted handles and the no-wipe control.
- **Validation:** `node tests/secret-boundary/private.mjs`

### ZJS-002: Native form
- **Status:** Complete: 2027-01-01
- **Intent:** Demonstrate submission without application JavaScript.
- **Expected Outcome:** ZJ-03 observes only expected navigation and correct acceptance and denial.
- **Validation:** `python3 tests/secret-boundary/route.py`

### ZJS-003: Closed verifier
- **Status:** Complete: 2027-01-01
- **Intent:** Detect deviations from the permitted form.
- **Expected Outcome:** ZJ-04 accepts the reference and rejects all 15 changes.
- **Validation:** `blood test cli/edda_web -k "secret probe" --engine native --offline`

### ZJS-004: JavaScript cleanup
- **Status:** Complete: 2027-01-01
- **Intent:** Bound the best-effort guarantee available to explicit JavaScript callers.
- **Expected Outcome:** ZJ-05 verifies cleanup paths, surviving copies and failed cleanup after transfer.
- **Validation:** `node tests/secret-boundary/buffer.mjs`

### ZJS-005: Optional JavaScript policy
- **Status:** Ready
- **Dependencies:** ZJS-003, ZJS-004
- **Intent:** Let developers choose an enforceable JavaScript ceiling independently of size.
- **Expected Outcome:** ZJ-06 accepts permitted integrations and rejects policy widening or undeclared code.
- **Validation:** Run the ZJ-06 matrix on generated bundles. Include a passing example per mode and independently reject widening, unexpected scripts, changed hashes and excess bytes. Check Tier 0 and legacy migration separately.

### ZJS-006: Bind verification to the release
- **Status:** Draft
- **Dependencies:** ZJS-002, ZJS-003, ZJS-005
- **Intent:** Bind the closed profile to packaged output and its declared receiver.
- **Expected Outcome:** ZJ-07 blocks mismatched assets, policies and missing host evidence.
- **Validation:** Compare an approved build and repackaged negative fixtures against ZJ-07.

### ZJS-007: Isolated origin trial
- **Status:** Draft
- **Dependencies:** ZJS-006
- **Intent:** Establish the actual boundary through a native receiver.
- **Expected Outcome:** ZJ-08 passes on three browser engines with no JS adapter or telemetry exposure.
- **Validation:** Review the HTTPS browser matrix and synthetic telemetry checks against ZJ-08.

### ZJS-008: Compiler and lifecycle research
- **Status:** Ready
- **Dependencies:** ZJS-001
- **Intent:** Determine whether a private module can be supported without fixture rewriting.
- **Expected Outcome:** ZJ-09 establishes compiler, authority and failure semantics independently of forms.
- **Validation:** Compare stock and candidate final binaries for ZJ-09 without export rewriting. Exercise internal creation, normal close, stale and cross-instance handles and forced traps. Record a blocked result if the compiler cannot produce the required ABI. Never infer trap-time erasure.
