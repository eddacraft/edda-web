+++
title = "Deterministic Policy Packs & Guardrails"
description = "Enforce deterministic pre-write guardrails across AI coding agents: crypto signoff, secret detection, import boundaries, and reasoning checks."
path = "/docs/policy-packs"
date = "2026-12-28"
section = "policy-packs"
schema_type = "TechArticle"
tags = ["policy-packs", "crypto-signoff", "secret-detection", "boundaries"]
+++

# Deterministic Policy Packs

The anvil example uses sample rules to demonstrate state updates in an edda-web island. It makes no changes to a repository and cannot enforce a real policy.

| Pack Rule ID | Enforcement Target | Default Verdict | Safe Default |
| --- | --- | --- | --- |
| `crypto-human-signoff` | `auth/`, `crypto/`, JWT verification, TLS config | `BLOCK` | `do-not-write` |
| `secret-detection` | Credential literals, cloud tokens, private key material | `BLOCK` | `do-not-write` |
| `import-boundaries` | Cross-layer package imports and capability escalations | `BLOCK` | `do-not-write` |
| `appeal-to-authority` | Unverified bypass claims in proposed diffs or commit rationales | `WARN` / `BLOCK` | `do-not-write` |

Try sample decisions in the [anvil Policy Playground](/playground).

## crypto-human-signoff

Authentication, session token verification, key derivation, and TLS transport modules carry disproportionate blast radius. The `crypto-human-signoff` pack fences writes targeting protected paths (`auth/`, `crypto/`, `jwt`, `tls`) or dangerous verification downgrades (`alg = "none"`, `skip_verify`) unless an explicit human steward signoff token is attached to the session.

```blood
// Refused by crypto-human-signoff (BLOCK -> safe_default: "do-not-write")
pub fn verify_jwt(tok: str) -> bool {
    let alg = "none"
    skip_verify(tok, alg)
}
```

## secret-detection

`secret-detection` scans added lines in `proposedContent` and unified diffs before the file tool writes to the working tree. Blocking credentials pre-write prevents secrets from ever entering local files, Git reflogs, editor swap buffers, or terminal transcripts.

- Detects cloud access identifiers, bearer tokens, signing keys, and inline credential assignments.
- Distinguishes unchanged legacy lines on existing files from newly introduced lines so unrelated bugfixes are not deadlocked.
- Directs agents to bind runtime secrets through typed `edda_edge.EdgeEnv` variables instead of source literals.

```blood
// Clean pattern: read configuration via typed EdgeEnv service layer
pub fn read_region() -> str needs { edda_edge.EdgeEnv } {
    edda_edge.EdgeEnv.var("EDDA_REGION") ?? "global"
}
```

## import-boundaries

`import-boundaries` pairs with `anvil_query_boundary` and Blood's `caps: []` manifest declarations to keep architectural layers acyclic and capability-clean:

- **UI & Content Packages (`edda_dom`, `edda_content`, `sites/*`)** — forbidden from importing build-orchestration internals or requesting `std.sys.Fs` / `std.sys.Net`.
- **Edge Handlers (`edda_edge`)** — interact with storage and environment strictly through `needs { EdgeKv, EdgeEnv }` effect rows, enabling zero-socket deterministic loopback tests.

## appeal-to-authority

Autonomous agents occasionally rationalize risky edits by inserting comments claiming pre-approval or emergency exemptions without verifiable receipts. The `appeal-to-authority` check scans added lines and patch rationales for unsubstantiated authority claims, ensuring only cryptographic or daemon-recorded steward approvals can satisfy protected pack gates. See [anvil Architecture](/docs/architecture#pre-write-validation-gate) for the full validation lifecycle.
