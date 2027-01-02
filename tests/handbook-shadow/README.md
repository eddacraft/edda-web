# Advisory handbook comparison

This is an optional Linux x86-64 check for trusted, local checkouts. It
does not run in public CI, require additional permissions on pull requests
or publish anything. Keep all existing Chrome, Firefox, WebKit, accessibility
and release checks. See the [obligations](obligations.md).

## Prepare the inputs

Use the standard handbook build with the reviewed blodbok generator,
Node 24 and npm. The private comparison needs an independently authorised
checkout of eddacraft/blood-cdp at
`46e9e641249f348884d39464780c1444a8e66a9e547e502e73163808358591ab`.
Only the 27 files in [the manifest](inputs.sha256) are copied. The
comparison verifies each staged file by SHA-256 before use. Never put
that checkout, its contents or an access token in this repository.

Use Python 3.12, Blood 0.0.30, Clang, unzip, GNU timeout and util-linux
unshare on a host supporting nested unprivileged Linux user, PID and
network namespaces. Supply the original Chrome for Testing archive at
[159.0.8154.112 linux64](https://storage.googleapis.com/chrome-for-testing-public/159.0.8154.112/linux64/chrome-headless-shell-linux64.zip).
The launcher checks the archive digest. Allow 1 GiB of temporary space.
Use LF line endings. Set BLOOD_CC for a non-default compiler.

## Run from the repository root

```sh
python3 -IB tests/handbook-shadow/check.py
npm ci --prefix tests --ignore-scripts --no-audit --no-fund
python3 -IB scripts/build-handbook.py
export BLOOD_CDP_CHECKOUT=/absolute/path/to/blood-cdp
export BLOOD_CDP_SHELL=/absolute/path/to/chrome-headless-shell-linux64.zip
python3 -IB scripts/handbook-shadow.py
```

The first command uses only Python and exercises the offline controls.
The direct comparison emits a JSON outcome on stdout and exits nonzero
when inconclusive. A passing comparison requires six fresh alternating
pairs plus both arms rejecting a changed heading and a thrown script
exception. The input revision, site fingerprint, helper manifest hash,
individual times in ns and medians in ms identify each measurement.
No time is ranked on an incomplete or failed run.

To opt in during normal local staging, export both variables above before
running `bash scripts/stage-handbook.sh` on a clean commit with the usual
browser configured. The existing browser test must pass first. Staging
creates its local snapshot before the optional comparison, sends the
advisory output to stderr and retains the snapshot even on a shadow
failure. Unset BLOOD_CDP_CHECKOUT to skip the comparison. The handbook
publication workflow is unchanged.

The two clients share a verified site and sandboxed Chromium version.
Private pipes drive the Blood client. Playwright uses its normal request
fulfilment and the candidate uses a private loopback HTTP server. Both
run inside a network namespace with only loopback. Elapsed times cover
whole client commands including launch and exit, excluding compilation
and fixture preparation. They cannot establish language speed or
cross-engine equivalence. Any route, reference, lockfile, client or
browser change requires a reviewed update to this comparison before
using new evidence.
