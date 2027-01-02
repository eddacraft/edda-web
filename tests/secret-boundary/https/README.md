# ZJS-007 isolated HTTPS trial

## Obligations fixed before execution

Baseline d9558f1. The original HTTP loopback fixture exercises Chromium
alone. No existing HTTP result qualifies as an HTTPS pass.

| ID | Required observation on each engine |
| --- | --- |
| 08-A | Verify the unpacked ZJS-006 bundle, revision, receiver digest and host record. Compare delivered form bytes and CSP against the approved inputs. Require TLS and no redirects. |
| 08-B | Use a fresh origin and profile. Check secure context, no opener, no service worker registrations, controller or intercepted responses. No application scripts or unexpected network destinations. |
| 08-C | Submit native forms. Reject an incorrect synthetic value with 403 and accept the correct encoded value with 200. Check fixed responses, CSP, opener isolation and no-store. |
| 08-D | Submit the correct value from a second loopback origin. Require an origin-specific denial. Reject absent origin, wrong content type and oversized body before handling values. |
| 08-E | Scan responses, URLs, browser diagnostics, receiver logs and output files for the marker. First prove a deliberately contaminated sample fails the scan. Never print submitted values. |
| 08-F | Run the engines concurrently twice. Keep every outcome. A failure, skip or missing observation leaves ZJ-08 open. |

All values are synthetic. The external driver knows the canary. Browser
form state, input events, request bodies and receiver memory necessarily
contain it. No production systems, sessions or external telemetry services
are involved.

## Reproduction

Use a clean Linux checkout with the pinned Blood toolchain, locked packages,
Go, OpenSSL, Node 24, Google Chrome and the Playwright Firefox and WebKit
binaries from the CI workflow. From the repository root run

```sh
blood pkg fetch
npm ci --prefix tests --ignore-scripts --no-audit --no-fund
tests/node_modules/.bin/playwright-core install --with-deps firefox webkit
bash tests/secret-boundary/https/run.sh
```

Use CHROME_BIN to select an installed Chromium executable. The driver launches
all three engines, waits for their initialisation, and checks for a positive
overlap across the three measured navigation intervals. A nonzero exit
invalidates the matrix. The temporary directory and its keys are removed
at exit. There is no change to the machine's trust store.

## Evidence from 2 January 2027

[CI run 53235643511](https://github.com/eddacraft/edda-web/actions/runs/53235643511/job/164858875557)
tested revision `35e01bc1457f88285dc7509ea70f340216966213692dc76c97a98bf008e17d33`.
Linux amd64, Blood 0.0.30, Go 1.26.11 and Playwright Core 1.66.0.
Receiver SHA-256 `38f00899a8d06c7100868d07a8b7180c29848fe93b0e39817dd60d02b84d94ef`.

| Engine | Round 1 | Round 2 | Invalid / valid / foreign POST in each round |
| --- | ---: | ---: | --- |
| Chromium (Chrome 158.0.8127.88) | 563 ms | 408 ms | 403 / 200 / 403 |
| Firefox 162.0 | 866 ms | 820 ms | 403 / 200 / 403 |
| WebKit 27.2 | 686 ms | 610 ms | 403 / 200 / 403 |

The three navigation intervals overlapped by 563 ms and 408 ms. Timings
include the driver and three complete form flows per engine. They exclude
launch and release verification. Two samples do not support a speed ranking.

Every lane passed 08-A through 08-E. In addition to the browser submissions,
the independent HTTPS client observed 403 for missing Origin, 415 for
wrong content type and 413 for excess size. No unexpected browser requests
or service worker registrations, controllers or intercepted navigations were
observed. The scanner detected the seeded control and found no marker in
the collected URLs, request and response header summaries, console and page
errors, response texts, receiver diagnostics, unpacked files or evidence
records. The separate SDK check rejected 36 negative release controls.

## Limits and next decision

- Playwright runs outside the application and inspects the page before
  typing. Each form is submitted by the browser directly to the compiled
  Go fixture. The fixture is disposable and has no sessions or user accounts.
- Each listener uses an ephemeral self-signed certificate. Browser contexts
  allow certificate errors for this local test. An independent HTTPS client
  validates the listener against the generated certificate. This does not
  qualify browser certificate trust, a public hostname or a reverse proxy.
- Each lane uses a fresh profile and a new loopback port. No pre-existing
  service worker is present. The origin control uses another port on the
  same host. No production logs, browser heaps, extensions or external
  telemetry systems were inspected.
- The approval and receiver inventory are generated locally for the trial.
  They exercise the offline gate without an independent operator attestation.
  The two-file directory is archived and unpacked separately from the SDK.
- Retain the test as a regression gate. Before a production claim, repeat
  on a dedicated staging origin with normal browser certificate checks,
  the intended receiver, authenticated evidence and a complete inventory of
  proxy, logging and tracing sinks. Require separate deployment authorisation.
