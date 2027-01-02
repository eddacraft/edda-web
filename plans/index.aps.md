# edda-web

| Field | Value |
| --- | --- |
| Status | In Progress |
| Owner | @eddacraft |
| Created | 2027-01-01 |

## Problem

Route budgets measure download size. Developers also need to know which
code can see a credential and what a cleanup claim actually covers.

## Success Criteria

- [x] Record four reproducible feasibility outcomes with negative controls.
- [x] Exercise the closed form over isolated HTTPS on Chromium, Firefox and WebKit.
- [x] Qualify the synthetic native receiver and proxy logs on a disposable staging stack.
- [x] Exercise a temporary public hostname and inspect final staging access logs, exported logs and traces.
- [x] Compile, build and verify a zero-JS sign-in project from both packaged template sets.
- [ ] Verify the intended deployed origin and telemetry before making a production claim.

## Constraints

Keep APS developer-only. Use APS 0.9.0 and run `aps --strict lint` and
`aps graph` from the root. Review validation commands before running
`aps audit ZJS` with the [lab prerequisites](../tests/secret-boundary/README.md).
No build or runtime dependency on APS. No real credentials in tests.

## Modules

| Module | Purpose | Status | Dependencies |
| --- | --- | --- | --- |
| [ZJS](modules/secret.aps.md) | Browser and host secret boundaries | In Progress | — |

## Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Extending fixture evidence to arbitrary applications | False assurance | Separate acceptance gates for policy, build and deployment |

## Decisions

- [ADR-001](../docs/decisions/001-zero-js.md) accepted on 1 January 2027. ZJS-005 and ZJS-008 are authorised in parallel. ZJS-006 authorised on 2 January 2027. ZJS-007 authorised on 2 January 2027 for the isolated HTTPS trial with synthetic data.
- ZJS-009 staging qualification authorised on 2 January 2027. ZJS-008 remains blocked on the private ABI.
- ZJS-010 authorised 2 January 2027. Prefer zero-JS for credential handling. JavaScript remains optional for ordinary application functionality. ZJS-008 remains blocked.
- ZJS-011 authorised 2 January 2027 for edda-vault on persistent staging. Preserve the zero-JS credential profile and optional JavaScript elsewhere. ZJS-008 remains blocked.
- On 2 January 2027 close ZJS-011 at local integration only. Defer persistent staging and authorise ZJS-012 for the framework. ZJS-008 remains blocked.
