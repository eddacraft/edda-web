# ZJS-011 verification mapping

Revision 1, authored by Codex lead. Owner @eddacraft for all obligations.
Subject is an isolated staging harness with synthetic vaults. Keep the
shipping CLI offline and local-only. No real user passphrases, production
credentials, hosted unlock API for customer vaults, sessions or key cache.
Keep the integration harness inside the vault repository.

| ID | Origin and observable | Expected result | Method and limits |
| --- | --- | --- | --- |
| ZJ-12A@1 | new, value | The real passphrase backend derives the key for an encrypted synthetic vault. Each new helper process opens the same file on a correct passphrase, denies a wrong one and treats missing evidence as an error. | example-test in an internal checkout with locked Rust dependencies. Verify the file digest is unchanged across receiver restarts. No fallback password comparator. |
| ZJ-12B@1 | inherited, operational | Four overlapping Chromium, Firefox and WebKit rounds retain packaged form, policy, isolation, denial and telemetry controls. | observation with Node 24, locked Playwright and the ZJ-10 stage command in the internal harness. Verify proxy and receiver outcomes and no synthetic marker. A private test CA and loopback qualify preflight only. |
| ZJ-12C@1 | new, operational | A dedicated reachable staging hostname and deployment identity survive independent runs, native receiver restart and fresh browser profiles. Require trusted TLS, exact package and backend identity, denied unauthorised access, no JS adapter and matching results on all engines. | observation at the same non-production origin across runs, using the deployed browser suite with the actual backend. Compare DNS name, release evidence and deployment identity. Temporary tunnels cannot pass. |
| ZJ-12D@1 | inherited, operational | A separate reader reconciles the expected authorised submission ledger against actual access records, logs and traces. Reject missing, duplicate, mismatched and contaminated evidence. | observation using the ZJ-11 observer and seeded examples on the staging sinks. Require sanitised counts, revisions and cleanup of synthetic records. Unknown or inaccessible sinks leave this open. |

Use the public release fixture at ae3d176 and the internal runner's native
adapter with no source transfer to this public repository. Baseline ZJ-10
uses a direct synthetic comparison, and ZJ-11 was temporary. Neither
qualifies ZJ-12. Retain all mandatory CI gates. Reuse the local browser
matrix to isolate adapter failures before a live test. Only A and B can
be exercised without deployed infrastructure. The APS command names the
preflight step in the instrumented checkout. Ordinary edda-web CI alone
does not validate the vault backend. Require independent operator evidence
for C and D before completion.
