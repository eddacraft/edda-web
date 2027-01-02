# Build a sign-in form without JavaScript

Use the credentials starter when you need a fixed HTML form that posts to
a native receiver on the same origin. It supplies the form and a Content
Security Policy (CSP). You supply the authentication backend. You can
complete this walkthrough offline with no passwords or JavaScript tools
once the SDK and its dependencies are ready.

## Create and check the project

Use a trusted [Linux SDK built from this revision](installation.md#package-a-local-checkout)
with [Blood 0.0.30 and the native toolchain](installation.md#prepare-the-toolchain).
The published v0.2.0-rc.1 archive predates this starter. Keep the SDK intact,
put its `bin` directory on your PATH and unset any stale `EDDA_WEB_ROOT`.
Only build trusted projects because the runner executes with your permissions.

Start in a writable directory outside the SDK. Choose a new name if
`login` already exists, even if it is empty. The starter refuses `--force`.

```sh
edda-web new login --credentials
cd login
blood check
edda-web build
edda-web verify
```

Inspect the two files in `dist/`.

- `index.html` contains a password field named `credential` and a submit
  button. The browser sends a standard form POST to `/submit`.
- `csp.txt` contains the policy for the HTTP `Content-Security-Policy`
  response header. Placing the file next to the HTML does not apply it.

Run `build` and `verify` without flags. This starter has a fixed output
directory and refuses Worker builds and `edda-web dev`. The development
server would inject a live-reload script.

## Try a change the compiler rejects

Open `site.blood` and compare it with the [example profile](examples/credentials/site.blood).
The three choices mean no page scripts, a native receiver and
the fixed submit path. Change only `receiver: .Native` to `receiver: .Worker`
and run `blood check`. Expect a compilation error because the receiver type
has no `.Worker` variant.

Restore `receiver: .Native` and repeat `blood check`, `edda-web build` and
`edda-web verify`. All three should succeed. A typed profile alone cannot
guarantee what a runner prints. The CLI also checks the actual HTML and
policy byte for byte against the reviewed files and rejects extra files.
Keep review records outside `dist/`.

## Review a release

Follow the [offline release protocol](specs/zero-js.md#zj-07-offline-release-protocol)
once you have a reviewed native receiver. Use `edda-web secret-release-report`
on the reviewed directory with the trusted revision and receiver digest.
Preserve the approved report separately. Run `edda-web verify-secret-release`
on a fresh extraction with that approval and an independent host inventory.

The operator must serve `GET /sign-in` with the reviewed CSP and
`Cache-Control: no-store` and route `POST /submit` to the native receiver.
Offline checks cannot establish that the live host does this, that the
receiver authenticates users, that logs and traces exclude credentials,
or that credentials are erased from memory.

## Recover from a rejected build

If a previous build left an extra file or a changed policy, inspect it
before continuing. Move the whole directory aside, then rebuild from
trusted sources. The CLI leaves existing files untouched.

```sh
test ! -e dist.saved && mv dist dist.saved
edda-web build
edda-web verify
```

For a working example of native form submission with synthetic values,
see the [isolated HTTPS trial](../tests/secret-boundary/https/README.md).
Its test receiver is for local verification only.
