+++
title = "Deterministic Policy Packs & Guardrails"
description = "Enforce deterministic pre-write guardrails across AI coding agents: crypto signoff, secret detection, capability boundaries, and clean writes."
path = "/docs/policy-packs"
date = "2026-12-28"
section = "policy-packs"
schema_type = "TechArticle"
tags = ["policy-packs", "crypto-signoff", "secret-detection", "boundaries"]
+++

# Deterministic Policy Packs

The anvil example uses sample rules to demonstrate state updates in an edda-web island. It makes no changes to a repository and cannot enforce a real policy. The identifiers below are the rule IDs the [playground](/playground) emits.

| Pack Rule ID | Enforcement Target | Default Verdict | Safe Default |
| --- | --- | --- | --- |
| `crypto-human-signoff` | `auth/`, `crypto/`, JWT verification, TLS config | `BLOCK` | `do-not-write` |
| `secret-detection` | Credential literals, cloud tokens, private key material | `BLOCK` | `do-not-write` |
| `zero-cap-boundary` | Ambient host capabilities and cross-layer imports in `caps: []` packages | `BLOCK` | `do-not-write` |
| `clean-prewrite` | Proposed writes that pass the active packs | `ALLOW` | `write` |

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
- Directs agents to bind runtime secrets through Worker secret bindings, not source literals and not public `EdgeEnv` values.

```blood
// Clean pattern: public configuration through typed EdgeEnv
pub fn read_region() -> str needs { edda_edge.EdgeEnv } {
    edda_edge.EdgeEnv.var("EDDA_REGION") ?? "global"
}
```

Secrets stay in the Worker's secret bindings. `EdgeEnv` is only for public strings such as a region label.

## zero-cap-boundary

`zero-cap-boundary` pairs with Blood's `caps: []` manifest declarations to keep packages free of ambient host I/O:

- **UI and content packages (`edda_dom`, `edda_content`, `sites/*`)**: forbidden from importing build-orchestration internals or requesting `std.sys.Fs` / `std.sys.Net`.
- **Edge handlers (`edda_edge`)**: interact with storage and environment through `needs { EdgeKv, EdgeEnv }` effect rows, so loopback tests can stay zero-socket.

The playground flags snippets that mention `std.sys.Fs`, `std.sys.Net`, `std.sys.Process`, `std.os.Libc` or `internal/db`.

## clean-prewrite

When a proposed write has a path, no secret literals, no capability leaks and no protected auth/crypto edits, the playground records `clean-prewrite` with `ALLOW`. An empty path returns the same rule as a warning so the sample can still attribute a verdict. See [anvil Architecture](/docs/architecture#pre-write-validation-gate) for the full validation lifecycle.
