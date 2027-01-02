# ZJS-010 deployed qualification

Plan revision 2. Author Codex lead. Owner @eddacraft for every row.
Use only a disposable GitHub-hosted Linux VM, a unique temporary Cloudflare
Quick Tunnel hostname, a native Go receiver and an OpenTelemetry Collector
on that VM. No persistent DNS, accounts, application JS or real passwords.
The receiver accepts only requests bearing a random run-specific test header.
Do not expose the form to ordinary visitors. Stop the tunnel before inspection
and remove the process, collector, ephemeral files and synthetic records.

| Obligation | Origin and observable | Subject and expected result | Method and limits |
| --- | --- | --- | --- |
| ZJ-11A@1 | new, operational | A unique public hostname serves the approved package over trusted HTTPS. An unauthorised GET and POST return 404. | observation of the real tunnel from browsers and Node with stock trust, exact host, no redirects or overrides. Only the live interval. |
| ZJ-11B@1 | inherited, value | The approved form and CSP reach each fresh context. No script, opener, service worker or off-origin requests. | example-test in Chrome, Firefox and WebKit in parallel twice. Retain ZJ-07 through ZJ-10 as separate gates. |
| ZJ-11C@1 | new, value | A native salted password verifier accepts only the correct synthetic password (200), denies an incorrect one and absent or foreign origin (403). | example-test via native forms and matched HTTPS controls. No sessions, customer identities, federation or persistent database. |
| ZJ-11D@1 | new, operational | Each observed submission has exactly one matching access record, exported log and trace with the expected outcome and public correlation ID. No synthetic input in inspected outputs. | observation by a separate process after shutdown, including browser diagnostics, tunnel output, receiver logs and real OTLP collector exports. Reject missing, duplicate, mismatched or contaminated evidence. Seed each sink and remove a record as example-test controls. |

The project profile uses Node 24, locked Playwright, Go 1.26, the pinned Blood
CLI and a disposable collector. Retain all existing mandatory CI checks.
Use the deployed run script for the four rows and record revision, versions,
per-engine results, overlap and record totals in Actions. Missing evidence
blocks the corresponding row. A loopback-only simulation cannot establish
public trust or export delivery. Reuse the existing local regression matrix
for the broader denial suite to avoid duplicating public deployments.
Trust the runner and provider for transport. The observer is separate from
the application, on the same VM. Provider-internal logs, other observability
vendors, memory erasure, the intended production hostname and production
identity integration are outside this staging result. Never extend a pass
to those systems.

## Revision 2 review controls

- A/B. Build and hash the native receiver before packing. Verify the
  extracted form with the release CLI against that revision, digest,
  pre-pack approval and a separate fixed operator inventory. Launch that
  binary only after rechecking the digest. Match the delivered HTML, CSP,
  no-store and fixed submission responses. Check URLs and responses for
  synthetic values. Never pass the private test header across origins,
  print it or save it in diagnostics.
- C. Use Go crypto/pbkdf2 with SHA-256, per-run random salt, 600000
  iterations and constant-time comparison against an in-memory synthetic
  account record. Use the correct password for both origin controls.
- D. The observer expects two origin denials plus wrong and correct
  submissions for each of six browser lanes, 14 authorised POSTs total.
  Exclude unauthorised 404 preflight and GET traffic from this ledger.
  The external driver supplies a unique public request ID for each POST.
  Check exact ID, outcome and multiplicity against this independent list.
  Reject seeded leaks in each output, missing rows, duplicates and changed
  statuses. The final staging sinks are the access file and the Collector's
  logs and traces file exporters. After shutdown use a distinct reader with
  read-only file access. There is no onward export. Keep only sanitised
  counts, tool versions, revision and conclusions.
- Teardown on exit, failure and cancellation. Confirm tunnel process exit
  and remove ephemeral material. The hosted VM is disposable.
- Baseline 35f129d has no public receiver or OTLP evidence. No deployment
  can pass on that state. The existing collector-independent audit accepts
  clean samples and rejects four seeded logs and a missing POST.

Independent design review of 0f18048 by mapping and boundary returned
REPLAN for incomplete package binding, origin controls, sink scope and
cleanup. Both reviewers passed revision 2 at 3098a28 before implementation.

Before publication, the verifier identified redirect propagation of a
custom gate header and incomplete shutdown evidence. Use a host-only,
Secure, HttpOnly test cookie instead. Limit browser CONNECT requests to
the assigned hostname on port 443 with no TLS interception. Node probes
reject redirects. Read tunnel logs after stop and require a successful
container listing to confirm removal.

## Live staging evidence

[First public deployment](https://github.com/eddacraft/edda-web/actions/runs/53256645230/job/164925963411)
on 23b6c58, 2 January 2027. Go 1.26.11, Cloudflared 2025.11.1,
OpenTelemetry Collector Contrib 0.139.0. Both image digests from this
run are pinned for the repeat. The branch-only CI step runs after the
ordinary build and direct HTTPS trial on a fresh hosted Ubuntu VM.

| Engine | Round 1 | Round 2 |
| --- | --- | --- |
| Chromium 158.0.8127.88 | Pass, 862 ms | Pass, 720 ms |
| Firefox 162.0 | Pass, 1086 ms | Pass, 1069 ms |
| WebKit 27.2 | Pass, 1052 ms | Pass, 927 ms |

ZJ-11A through D passed. Overlap was 862 and 719 ms. The two control
requests plus twelve browser submissions produced 14 matching access,
log and span records per sink, zero markers. Anonymous GET and POST
returned 404. The hostname digest and receiver digest are in the job log.
The tunnel, collector and temporary files were removed. The overall run
failed the separate ZJ-10 WebKit control. Its cancellation is not evidence
of certificate rejection. The earlier run 53256059978 stopped at that
same control before deployment.

Run 53257197750 passed the local matrix but failed public readiness
before exercising a credential. The first 45-second window did not
distinguish DNS propagation from other readiness failures. Allow up to
120 seconds for DNS, connection startup and transient gateway statuses
only. Reject unexpected responses and certificate errors immediately.
Never repeat an individual submission to turn a failure into a pass.

## Final qualification

[Attempt one](https://github.com/eddacraft/edda-web/actions/runs/53257794181/job/164929575407)
on 452de024c6277419f1bf3b156a2cdf4c3adc84ad742968553a0f84449c3d52cf
observed ENOTFOUND and then an unresolved readiness error before sign-in.
The diagnostic does not establish whether the cause was the certificate
or the gateway response. The 120-second limit controls when a new probe
can start. An in-flight request and backoff can take another 14.5 seconds.
Both failed readiness attempts removed their tunnels and temporary files.

[Fresh deployment of the same revision](https://github.com/eddacraft/edda-web/actions/runs/53257794181/job/164931386835)
passed all ZJ-11 rows and the full CI suite. The dedicated hostname SHA-256
was 68a07944c1946bb455716a7b9e4f41ae04317155245ef3583333bb68ba5f991b.
The receiver SHA-256 on both successful runs was
f034d04a0d594a5c4f74c6cebced5ae105eb6f0a7c70d2cecf965b38f2ef182b.

| Engine | Round 1 | Round 2 |
| --- | --- | --- |
| Chromium 158.0.8127.88 | Pass, 772 ms | Pass, 673 ms |
| Firefox 162.0 | Pass, 893 ms | Pass, 901 ms |
| WebKit 27.2 | Pass, 979 ms | Pass, 987 ms |

Overlap was 772 and 673 ms. The observer running as nobody matched 14
access records, 14 exported logs and 14 linked spans with no markers.
All 12 local ZJ-10 lanes passed as well. These are test flow durations.
Two successes in four public deployments qualify behaviour on the
reachable hosts only. Do not infer availability or production readiness.

For an authorised repeat use a fresh GitHub-hosted Ubuntu runner, Docker,
Go 1.26 and the CI build and browser setup. Run the Validation command
in APS immediately after the direct HTTPS step. The one-off PR invocation
was removed after evidence capture. Ordinary CI keeps the full ZJ-10 gate.
A new build, host or receiver needs fresh live evidence before qualification.
