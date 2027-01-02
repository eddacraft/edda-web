# ZJS-012 verification mapping

Revision 1. Author Codex lead. Owner @eddacraft throughout. Subject is
the closed sign-in starter. Use Blood 0.0.30, the packaged CLI and
the existing CI browser tools. Retain all mandatory checks. Run
`bash tests/secret-boundary/credentials.sh target/edda-web` from the
repository with an absolute EDDA_WEB_ROOT or the SDK binary in bin.

| ID | Origin and observable | Method and acceptance |
| --- | --- | --- |
| ZJ-13A@1 | new, state | example-test. From an empty directory run edda-web new login --credentials. Reject --force and non-empty targets without altering files. The default starter stays unchanged. |
| ZJ-13B@1 | new, error | example-test. Compile the generated site with blood check. Mutate one choice at a time to request runtime JS, a Worker receiver or custom action. Each must fail compilation. Restore the typed profile and require success. |
| ZJ-13C@1 | inherited, equivalence | equivalence-check. Build with edda-web build, verify with edda-web verify and compare dist/index.html and dist/csp.txt byte for byte to ZJ-07. Fail closed on altered runner output, extra files, policy drift, Worker builds and dev reload. Retain the existing release and browser controls. |
| ZJ-13D@1 | new, operational | observation. Follow the published example and repeat the starter flow against the packaged Linux SDK with JavaScript tools blocked. Validate the documentation links and confirm the example matches the generated source. |

Only the reviewed form and CSP qualify. Trusted build inputs and compiler
are assumed. A typed declaration cannot constrain an edited runner, so
check the actual output independently. The offline CLI cannot verify
deployment, native authentication, external telemetry or memory erasure.
No new deployment or crypto dependency is required. Record negative
controls and CI evidence here before completion.

## Review and baseline

The independent mapping and boundary reviews passed revision 1 before
implementation. Both require separate compiler and final-output evidence.
At 093b65d the baseline CLI exited 1 for `new login --credentials`
with an unexpected argument diagnostic. Keep the compile checks paired
with a successful unchanged site and require the rejected variant's name.
The direct HTTPS matrix packages a freshly built starter after comparing
it with the independently approved fixture. The proxy matrix retains its
existing inputs. Neither test accesses a production system.
