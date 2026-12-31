# Security policy

## Report a problem privately

Use [GitHub private reporting](https://github.com/eddacraft/edda-web/security/advisories/new)
when available, or email [security@eddacraft.ai](mailto:security@eddacraft.ai).
Keep suspected vulnerabilities out of public issues and pull requests.

Include the commit or SDK revision, Blood version, build target, affected
route or command, expected behaviour and observed impact. Share a minimal
reproduction using synthetic data. Omit tokens, cookies, live credentials,
personal data and private site content.

## Supported scope

Maintainers consider fixes for the current preview on `main`. Reproduce on
that revision when practical. Production adoption remains subject to the
[release readiness checks](docs/readiness.md).

## Trust boundaries

- Build trusted projects only. The CLI compiles and runs the native runner
  with your local privileges. Empty capability lists on views and islands
  do not isolate the runner or sanitise markup.
- Treat generated files as public, including search indexes, JSON-LD, route
  metadata and agent exports. Keep drafts and private data out of build inputs.
  Use text nodes for untrusted strings and review raw HTML and URLs.
- Apply [Access configuration](docs/access.md) before serving protected assets.
  Authorise each sensitive operation in the application. Use isolated data
  and credentials for [preview deployments](docs/previews.md).
