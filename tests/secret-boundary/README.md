# Credential boundary experiments

Use a native Tier 0 form for the next prototype. Keep the WASM work separate.
The module has no demonstrated path from a password field into private memory
without exposing the value to a host. The form needs no such transfer.

Run all four probes concurrently from the repository root with
`bash tests/secret-boundary/run.sh`. Use Blood 0.0.30 with the workspace
dependencies fetched, wasm-ld, Node, Python 3, the locked test dependencies
(`npm ci --prefix tests`) and Chrome. Set BLOOD_BIN, BLOOD_WASM_LD or CHROME_BIN
for non-default paths. Only synthetic values belong in these tests.

## Private WASM — conditional

Blood 0.0.30 (#b47e811c), wasm32-unknown, size optimisation and full LTO
produced a zero-import module. Stock exports included memory, the allocator
and a trap pointer. The fixture rewrites only the export section in memory.
The restricted instance exposed only probe_open and probe_close. It rejected
zero, altered and stale handles after reuse. The first handle repeated across
fresh instances. Treat it as an instance-local identifier, never as authority.

The original module provides an observation window into the same code and data.
Before close, a unique 64-byte synthetic sequence was visible. Immediately after
close all 64 bytes at that address were zero. Removing Vec.zeroize left the
last 60 bytes intact even though the complete sequence disappeared. That is
why the test checks the original address. This covers normal close of one
allocation. It says nothing about transient copies, trap paths, termination,
or a host that can replace the module. No private module ships from this test.

## Browser submission — passed on Chromium loopback

The native test compares the served fixture to edda_dom.render_document output
plus a newline. A fresh Chromium context loads the form from a dedicated loopback
origin. The external Playwright driver knows the synthetic input. The page
has no application JavaScript. Chrome submits the native form directly to a
Python receiver, which checks the origin, encoding and decoded field. The
wrong value returned 403 and the expected value including +, &, = and %
returned 200. The driver checks the exact response bodies and observed
navigation URLs, and verifies the form policy header.

This tests the browser-to-receiver path only. Browser internals and the
receiver see plaintext. A production trial still needs HTTPS, a dedicated
origin without existing service workers, and checks of the real edge,
request logging and authentication integration. The loopback listener
is temporary and does not issue sessions.

## Verification — passed for one closed profile

The opt-in edda_verify.check_secret_probe function accepts one exact document,
policy and two-file inventory. The CLI package test reads the served files
and checks 15 negative cases. These cover tier, island count, cohort URL,
a generated island with synthetic props despite Tier 0 metadata, GET,
external action, inline handler, prefilled value, button override, script,
missing policy and four extra outputs (JS, source map, JSON and WASM).
Diagnostics use fixed strings. Even benign template changes require review.

The ordinary verify command remains unchanged. Before generalising, bind
sensitive route declarations to final build output and deployed headers,
then rerun the negative cases against that integration. This experiment
does not scan arbitrary sites or certify a deployment.

## JavaScript buffer — limited to owned storage

ZJS-004 ran in Node. A retained view observed 64 zero bytes after success,
a synchronous exception and promise rejection. An independent copy retained
all 64 original bytes. Transferring ownership preserved the bytes at the
destination and the attempted cleanup threw TypeError. Both controls are
cleared separately in the test. This is not a browser heap measurement or
a general-purpose secret library.

## Evidence • 1 January 2027

Two concurrent four-lane runs exited 0 on base eb13c8a with this branch's
runner and buffer test. Blood 0.0.30, Clang 19.1.7, wasm-ld 23.1.5, Node
24.24.0, Playwright Core 1.66.0 and Chromium 158.0.8127.0 on Linux x86-64.
All ten locked Blood dependencies verified. No live credentials or deployments.

| APS | Obligation | Observed result |
| --- | --- | --- |
| ZJS-001 | ZJ-01, ZJ-02 | 7 stock exports, 2 restricted functions, 0 imports, repeated initial handle across instances. Wipe and no-wipe controls passed. |
| ZJS-002 | ZJ-03 | 2 GETs and 2 POSTs. Denial 403 and acceptance 200. No application scripts. |
| ZJS-003 | ZJ-04 | 1 native test executed, 0 skipped. Reference accepted and all 15 mutations rejected. |
| ZJS-004 | ZJ-05 | 3 exit paths cleared, copy survived and transfer raised cleanup error. |

[Specification and open obligations](../../docs/specs/zero-js.md) · [APS](https://github.com/eddacraft/edda-web/blob/main/plans/modules/secret.aps.md)

[Follow-up obligations and results](obligations.md) cover the JavaScript
policy and the separate compiler experiment. The four-lane runner above
does not include the blocked compiler gate.

[ZJS-007 isolated HTTPS trial](https/README.md) covers two parallel rounds
of Chromium, Firefox and WebKit. Its Go receiver is a test-only dependency.
