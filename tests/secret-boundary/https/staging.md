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
