# Secret boundaries

| ID | Owner | Status |
| --- | --- | --- |
| ZJS | @eddacraft | In Progress |

**Last reviewed:** 2027-01-02

## Purpose

Measure the [specified obligations](../../docs/specs/zero-js.md) independently.
[ADR-001](../../docs/decisions/001-zero-js.md) was accepted on 1 January 2027.
ZJS-005 and ZJS-008 were authorised independently. See the [verification record](../../tests/secret-boundary/obligations.md).
ZJS-006 authorised 2 January 2027. ZJS-007 authorised 2 January 2027 for the isolated HTTPS trial only.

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

- Production deployment, production credentials, publishing packages and changes to upstream Blood.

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
- **Status:** Complete: 2027-01-01
- **Dependencies:** ZJS-003, ZJS-004
- **Intent:** Let developers choose an enforceable JavaScript ceiling independently of size.
- **Expected Outcome:** ZJ-06 accepts permitted integrations and rejects policy widening or undeclared code.
- **Validation:** `blood test pkg/edda_build -k "JS policy" --engine native --offline`

### ZJS-006: Bind verification to the release
- **Status:** Complete: 2027-01-02
- **Dependencies:** ZJS-002, ZJS-003, ZJS-005
- **Intent:** Bind the closed profile to packaged output and its declared receiver.
- **Expected Outcome:** ZJ-07 blocks mismatched assets, policies and missing host evidence.
- **Validation:** `bash tests/secret-boundary/release.sh`
- **Evidence:** [ZJ-07](../../tests/secret-boundary/obligations.md#zj-07-results) and the mandatory source and SDK installation checks.

### ZJS-007: Isolated origin trial
- **Status:** Complete: 2027-01-02
- **Dependencies:** ZJS-006
- **Intent:** Establish the actual boundary through a native receiver.
- **Expected Outcome:** ZJ-08 passes on three browser engines with no JS adapter or telemetry exposure.
- **Validation:** `bash tests/secret-boundary/https/run.sh`
- **Evidence:** [ZJ-08 matrix, controls and scope](../../tests/secret-boundary/https/README.md). Qualification covers only the isolated trial with synthetic values.

### ZJS-008: Compiler and lifecycle research
- **Status:** Blocked: private ABI still exports memory and runtime helpers
- **Dependencies:** ZJS-001
- **Intent:** Determine whether a private module can be supported without fixture rewriting.
- **Expected Outcome:** ZJ-09 establishes compiler, authority and failure semantics independently of forms.
- **Validation:** `node tests/secret-boundary/lifecycle.mjs`
- **Blocker:** Blood 0.0.30 with wasm-ld 23.1.5 still exports memory, allocation, free and trap-pointer functions. Exit 2 is a failed ABI gate. Repeat with a supported private-memory link profile. No binary rewriting or trap-time erasure claim.

### ZJS-009: Staging qualification
- **Status:** Complete: 2027-01-02
- **Dependencies:** ZJS-007
- **Intent:** Qualify the packaged sign-in route through a TLS reverse proxy with synthetic inputs only.
- **Expected Outcome:** ZJ-10 passes twice in parallel on three engines with browser trust checks and independent log inspection. Record deployment-specific gaps separately.
- **Validation:** `bash tests/secret-boundary/https/stage.sh`
- **Evidence:** [Scope and acceptance criteria](../../tests/secret-boundary/https/staging.md). Authorised 2 January 2027. No production deployment.

### ZJS-010: Deployed environment qualification
- **Status:** Complete: 2027-01-02
- **Dependencies:** ZJS-009
- **Intent:** Exercise a dedicated public HTTPS staging origin, native password verification and actual application logs and traces with synthetic inputs.
- **Expected Outcome:** ZJ-11A–D pass in two concurrent three-engine rounds. Provider-internal telemetry and production qualification remain separate.
- **Validation:** `bash tests/secret-boundary/deployed/run.sh`
- **Verification mapping:** [ZJ-11](../../tests/secret-boundary/deployed/README.md)
- **Authority:** Authorised 2 January 2027 for temporary staging only. No real users, production credentials or persistent routes.
- **Evidence:** [Two successful deployments and readiness failures](../../tests/secret-boundary/deployed/README.md#final-qualification). Applies to temporary staging only.

### ZJS-011: Local vault integration (persistent staging deferred)
- **Status:** Complete: 2027-01-02
- **Dependencies:** ZJS-010
- **Intent:** Exercise zero-JS edda-vault passphrase handling using synthetic vaults on loopback. The original persistent staging goal is deferred.
- **Expected Outcome:** Closure scope revised 2 January 2027 to ZJ-12A and B only. C and D remain unverified.
- **Validation:** `bash tests/secret-boundary/https/stage.sh`
- **Verification mapping:** [ZJ-12](../../tests/secret-boundary/vault.md)
- **Authority:** Authorised on 2 January 2027 for isolated staging. No production data, remote access to user vaults or change to the local CLI contract.
- **Evidence:** [Synthetic preflight](../../tests/secret-boundary/vault.md#preflight-results) passed A and B on 2 January 2027. C and D remain unverified. No hosted unlock service was deployed.

### ZJS-012: Zero-JS credential starter
- **Status:** Complete: 2027-01-02
- **Dependencies:** ZJS-006, ZJS-007
- **Intent:** Give developers a closed sign-in starter with typed Blood enforcement, documented examples and native release verification.
- **Expected Outcome:** ZJ-13A through D pass without changing ordinary site defaults or making a deployment claim.
- **Validation:** `bash tests/secret-boundary/credentials.sh target/edda-web`
- **Verification mapping:** [ZJ-13](../../tests/secret-boundary/credentials.md)
- **Evidence:** [Packaged starter and browser results](../../tests/secret-boundary/credentials.md#results).
