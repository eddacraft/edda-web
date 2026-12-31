+++
title = "anvil example and capability boundaries"
description = "Pre-write validation gates, resident semantic graph context, GATT-006 completeness attestation, and zero-capability Blood isolation."
path = "/docs/architecture"
date = "2026-12-28"
section = "architecture"
schema_type = "TechArticle"
tags = ["anvil", "gatt-006", "decision-integrity", "blood"]
+++

# Overview

anvil separates **context exploration** from **authoritative write decisions** so autonomous coding agents can move at machine speed without bypassing engineering governance:

1. **Read-Only Semantic Graph (`anvil_search_symbols`, `anvil_impact_of_change`)** — answers structural identity, dependency, caller, and affected-test queries with explicit completeness receipts.
2. **Pre-Write Validation Gate (`anvil_validate_write`, `anvil_apply_patch`)** — evaluates every proposed create, edit, rename, or delete before bytes touch disk.
3. **Architecture & Merge Gates (`anvil_query_boundary`, `anvil_gate`)** — enforces cross-package import boundaries and AST catalogue rules before merge.

Explore the interactive policy simulator in the [anvil Policy Playground](/playground) or build the showcase via [the CLI guide](/cli).

## Pre-Write Validation Gate

In this example, a client submits proposed writes to `anvil_validate_write` or `anvil_apply_patch` prior to execution. The simulator shows sample decisions. The host controls which operations can actually run.

| Decision | Safe Default | Agent Obligation |
| --- | --- | --- |
| `allow` | `write` | Proceed with the exact validated edit via the workspace file tool. |
| `warn` | `write` | Surface diagnostics to the operator, then apply the validated edit. |
| `block` | `do-not-write` | Halt the write immediately; remediate reported diagnostics and re-validate. |
| `gateUnavailable` | `write` | Disclose that validation was offline before proceeding. |

```json
{
  "schema": "anvil.validate_write.v1",
  "decision": "block",
  "summary": "Protected authentication surface requires human steward signoff.",
  "diagnostics": [
    {
      "ruleId": "crypto-human-signoff",
      "severity": "error",
      "path": "src/auth/jwt_verifier.blood"
    }
  ]
}
```

## GATT-006 Attestation

Graph queries over large repositories can encounter pagination limits, node budgets, or heuristic dynamic-dispatch edges. Under **GATT-006**, every `ready` graph response carries an `attestation` envelope so an agent never mistakes a truncated prefix for a complete proof of absence:

| Attestation Mode | `total.kind` | `bounds` / `next_cursor` | Required Agent Behavior |
| --- | --- | --- | --- |
| Exact Complete Graph | `"exact"` | `bounds: "none"`, `next_cursor: null` | Safe to treat returned symbol or caller rows as exhaustive. |
| Bounded Prefix | `"at_least"` | `node_budget`, `byte_ceiling`, or `session_ceiling` | Disclose bounded prefix or narrow the query scope. |
| Paged Cursor | `"at_least"` | `page_limit` + opaque `next_cursor` | Echo `next_cursor` verbatim until all pages are consumed. |

```json
{
  "status": "ready",
  "attestation": {
    "spec": "GATT-006",
    "completeness": "bounded_prefix",
    "total": { "kind": "at_least", "count": 200 },
    "bounds": "node_budget",
    "egress": "identity_only"
  }
}
```

## Capability Isolation

`edda-web` extends Decision Integrity into the web delivery tier using Blood's capability-typed package system. Every view, router, content parser, and WASM island package compiles with empty capability sets:

```blood
Package {
    name: "eddacraft_public"
    caps: []
    test_caps: []
    ffi: Ffi { symbols: ["edda_*"] }
}
```

Empty capability lists restrict ambient host operations. The runner, browser and Worker still perform effects and must control the data they pass to views. Review trusted code and HTML before publishing. See [Deterministic Policy Packs](/docs/policy-packs) and the [edda-web Framework Guide](/docs/edda-web) for full enforcement details.
