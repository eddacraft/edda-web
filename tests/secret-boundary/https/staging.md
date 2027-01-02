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
