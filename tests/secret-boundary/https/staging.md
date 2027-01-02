# ZJS-009 staging qualification

Authorised 2 January 2027 against 707faf0. Use a disposable Linux runner,
synthetic values and fresh browser profiles. Keep ZJS-008 blocked.

| Obligation | Acceptance test |
| --- | --- |
| ZJ-10A | Each engine must reject a certificate with a mismatched hostname and load the approved origin with normal certificate checks enabled. |
| ZJ-10B | Terminate TLS at Nginx, verify upstream TLS, preserve the external origin and verify the unpacked package, receiver digest, policy and delivered bytes. |
| ZJ-10C | Repeat ZJ-08 isolation, native submission and denial controls through the proxy. Require 403/200/403 for incorrect, valid and foreign submissions. |
| ZJ-10D | Independently check proxy access and error logs and receiver output after shutdown. Require matching POST status sequences, reject missing records and detect a seeded marker. Retain the external browser and artefact scan. |
| ZJ-10E | Run Chromium, Firefox and WebKit with positive overlap in two rounds. Any skipped engine or missing control fails the run. |

The existing direct trial accepts certificate errors and has no proxy log.
It cannot satisfy A, B or D. The staging fixture cannot qualify a public CA,
an external telemetry provider, production identity backend or memory erasure.

## Reproduction and limits

Run the staging step of CI on a fresh GitHub-hosted Ubuntu runner after
the ordinary HTTPS trial. Install Nginx and libnss3-tools. Run
`bash tests/secret-boundary/https/stage.sh`. The script generates a
short-lived private test CA and removes its signing key before launching
browsers. It uses disposable NSS profiles and temporarily adds the CA to
the runner trust store for WebKit. The exit trap removes the trust anchor.
No public DNS, permanent deployment or production data is required.

The browser sends native forms to a loopback Nginx listener. Nginx
verifies the receiver certificate against the test CA and receiver.test.
The proxy preserves the external Host header. A different port serves
the foreign-origin control. The log observer runs after shutdown and
checks method and status records. It has no production log access.
Run `node tests/secret-boundary/https/audit.test.mjs` for the standalone
observer controls. Diagnostics are limited to the pre-input certificate control and fixed test outcomes.

## Observed evidence on 2 January 2027

The [first attempt](https://github.com/eddacraft/edda-web/actions/runs/53238365856)
failed ZJ-10A in WebKit round two. Five lanes passed. The original
diagnostics could not distinguish an unexpected navigation outcome from
an unrecognised error. No inference about browser acceptance is justified.
Use distinct ports per round, a 200 response if the wrong host is reached,
an independent Node check for ERR_TLS_CERT_ALTNAME_INVALID and explicit
browser certificate errors. Preserve failures and never retry individual lanes.

[Qualification run](https://github.com/eddacraft/edda-web/actions/runs/53238884987/job/164869255569)
on d252154d69094ffe8464cc850147e1be0fe7c206f00394c9b5a91b8134e652d8
used Nginx 1.24.0 and receiver SHA-256
`e9c90e38095ddd0defbe0d36c6723ae5cde4b4bd60cc52114036262e3963bef9`.

| Engine | Round 1 | Round 2 |
| --- | --- | --- |
| Chromium 158.0.8127.88 | Pass, 626 ms | Pass, 514 ms |
| Firefox 162.0 | Pass, 824 ms | Pass, 718 ms |
| WebKit 27.2 | Pass, 950 ms | Pass, 844 ms |

ZJ-10A through E passed. Each three-form interval overlapped the other
engines by at least 625 ms in round one and 514 ms in round two. These
durations include automation. Each lane produced the expected six POST
records (three HTTPS probes and three native submissions). No synthetic
marker appeared in the inspected outputs. All four seeded streams and
the missing-record control failed closed. The original direct trial also
passed twice on all engines.

This result covers the disposable staging scope only. Before making a deployed
claim, repeat with the actual staging hostname, certificate chain, intended
receiver and ingress configuration. Have a separate reader verify that
the synthetic transaction reached each expected logging and tracing sink
and that none retained the value. Missing sink access leaves that gate open.

The [evidence repeat](https://github.com/eddacraft/edda-web/actions/runs/53239633288)
failed ZJ-10A in WebKit round two with "Operation was cancelled".
Cancellation does not count as certificate rejection. Require a successful
navigation to the trusted document on the same page before moving to the
wrong-host endpoint. Keep the explicit certificate error requirement and
run four full parallel rounds per staging invocation. The current PR check
is authoritative for this revision. Any failure reopens qualification.

The deployed trial exposed further WebKit navigation cancellations in
the local control. Restricting the wrong listener to TLS 1.2 did not
resolve them and was reverted. For WebKit, use a separate empty observer
page in the trusted context to request the wrong host without replacing
the document. Require a failed browser fetch and a certificate-specific
network event for the exact URL. Cancellation alone is still a failure.
No change to the credential form, public deployment or trust settings.
