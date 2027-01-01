# ADR-001 — Optional JavaScript and secret handling

Accepted on 1 January 2027 • [Specification](../specs/zero-js.md) • [APS](https://github.com/eddacraft/edda-web/blob/main/plans/modules/secret.aps.md)

## Context

A tiny script can read a whole credential. The current [island bridge](../../js/island.js)
reads input values and key events, turns responses into text and accesses
exported memory. The [Worker adapter](../../pkg/edda_edge/cloudflare.blood)
decodes request bodies, collects headers and builds JSON before Blood runs.
A route shipping zero script says nothing about that second boundary.

## Decision

Keep Blood sufficient for application authors. Keep JavaScript available for
existing libraries and vendor integrations. Default new projects to framework
runtime only. Preserve Tier 0 as script-free. Require declared exceptions,
separate from byte budgets, and make a sensitive route stricter than its parent.
Do not silently upgrade existing sites to a breaking policy.

Prioritise a dedicated script-free origin and native POST receiver. Keep
long-lived credentials in a trusted service or authenticator. Expose narrowly
authorised operations to interactive pages. Treat the ability to trigger an
operation separately from the ability to read its input.

Reserve private WASM for values generated or unwrapped inside a reviewed module.
Keep JS cleanup a separate, optional convenience for already exposed mutable
data. Neither path qualifies a credential form for a stronger claim.

## Options considered

- Removing JS would lose existing browser integrations and require replacing
  the island host. Keep that cost optional for applications that need it.
- A universal JS wipe cannot account for strings, clones or runtime copies.
- A private module alone cannot protect a password already read by the host.
- Size limits remain useful for performance but cannot establish confidentiality.

## Consequences

A strict form loses client-side enhancements and needs a dedicated deployment
path. Explicit integrations add review and inventory work. A same-realm library
can see its surrounding document. Declarations describe intended capabilities,
while isolation requires an enforced browser or service boundary.

Start with the smallest closed form profile. Expand only after final output and
deployed policy checks agree. Roll back by removing the affected route from
service or restoring its last verified release. Never fall back to a JS handler.
Accepting this decision changes no shipping defaults or public API.
