# Protect a portal with Cloudflare Access

Use the generated Worker for user sign-in on an existing Access application.
Access handles sign-in and application policy. edda-web checks the application
assertion again before serving a protected asset or calling the handler.
The site still decides what that person may read or change.

## Choose paths when building

Add a field to the `edda_build.BuildSiteInput` returned by `bundle()` in
`runner/runner.blood`.

```blood
access_paths: ["/portal", "/api/team"],
```

An empty list is the public default. Each prefix covers that path and its
descendants on every method. For example, `/portal/inbox` is protected and
`/portals` is public. Use `/` to protect the whole host. Otherwise use literal
ASCII letters, digits, hyphens and underscores in each path segment. Trailing
slashes, wildcards and route parameters in the policy are invalid. A build
with a policy rejects ambiguous request paths such as encoded separators.

Use the following guard inside a protected handler, including any alternate
routes that can reach the same data.

```blood
let .Some(person) = req.access else {
    return edda_edge.EdgeResponse.text(401u16, "Sign in required")
}
// Use person.subject for per-user lookups. person.email can be empty.
return edda_edge.EdgeResponse.json(200u16, std.json.encode(person))
```

Identity is per request. Public routes get `.None`, even if the request
carries a token. Never infer identity from request headers or a form field.
When Access is enabled, the host removes `cf-access-*`, `x-edda-*` and the
Access authorisation cookie before forwarding any route to WASM. Public-only
builds retain application headers and cookies. Every build reserves
`x-edda-env-*` for configured public environment headers. Only accept the
raw WASM request envelope from your trusted host.

Keep private data out of prebuilt HTML, content documents, public route
metadata, JSON-LD, island state and assets. A route policy cannot retract
information copied to another path such as `/llms-full.txt`. Render
sensitive content dynamically after authorisation. Set `public_index: false`
on private routes. Route names and summaries may still appear in the route
manifest and OpenAPI.

## Configure the Worker

1. Run `edda-web verify` and `edda-web build --target cloudflare`.
   Deploy the generated module, WASM and assets as one unit. Retain the
   generated [Worker-first routing](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/)
   setting `run_worker_first = true`. Keep the asset directory private.
   The CLI refuses static export and local serving when Access is enabled.
2. Configure the following Worker variables in the target environment.
   Rebuilding replaces generated configuration files. Keep environment
   configuration separately and apply it with each deployment.

   | Variable | Example or source |
   | --- | --- |
   | `ACCESS_ISSUER` | `https://example-team.cloudflareaccess.com` without a trailing slash |
   | `ACCESS_AUD` | The Access application's AUD tag, exactly as issued |

3. Check the Access application covers all intended hostnames and paths.
   Avoid additional routes and public aliases to private data. A bare
   Worker URL does not provide an interactive login flow. Use one issuer
   and audience per Worker. Service tokens without a user subject are
   outside this integration.

The Worker verifies the [application token](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/application-token/)
in `Cf-Access-Jwt-Assertion` with Web Crypto. It uses the configured team's
[signing keys](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/),
matches `kid`, and checks RS256, issuer, audience, expiry, issue time,
not-before when present, and a nonempty subject. Public keys are cached
in the isolate for up to 60 seconds. An unknown key ID is remembered for
10 seconds so that kid cannot drive a certs fetch on every request. A
different new kid, such as during rotation, can still refresh the cache
before it expires. Protected responses are marked private and are not stored.

The certs fetch uses `redirect: "error"`. Cloudflare enables that mode by
default only for [compatibility dates on or after 2026-12-22](https://developers.cloudflare.com/changelog/post/2026-11-28-fetch-redirect-error/).
The generated `wrangler.toml` uses `2026-12-28` and, when Access is on,
emits `compatibility_flags = ["fetch_redirect_error"]`. A build with
`access_paths` fails if `compat_date` is earlier than 2026-12-22.

## Check a deployment

Run `blood build -o target/edda-web && bash tests/access.sh` in the framework
checkout for deterministic tests. The fixture uses generated signing keys,
a local key source and real compiled handlers. It never signs into Access.

Use a separate test application. For a partial policy with a public neighbour,
request that route anonymously and confirm it receives no identity. For a
whole-host policy (`/`), expect protection on the home page and assets too.
Request a protected route anonymously and verify the challenge or denial.
Sign in with an allowed test account, check the expected subject inside
the application, then sign out and confirm access ends. Repeat with a
disallowed user. Confirm denied requests caused no storage operations.
Do not attach identity tokens or personal data to verification logs.

| Worker result | Check |
| --- | --- |
| 400 invalid_path | Use a canonical URL without ambiguous separators or double encoding. |
| 401 access_required | Check the application policy, assertion header, AUD, time window, key ID and user subject. |
| 503 access_unavailable | Check the two variables and reachability of the configured team's certificate endpoint. Verification errors deny access. |

If qualification fails, remove the affected test route or roll back to
a known protected deployment. Keep the Access policy active throughout.
