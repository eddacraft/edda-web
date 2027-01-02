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
