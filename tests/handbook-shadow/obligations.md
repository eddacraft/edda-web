# Handbook shadow obligations · 2 January 2027

Authorised for isolated comparison only. Keep the existing handbook and
publication checks. Preserve the current release paths and active browser
test even if every shadow run passes.

| ID | Positive evidence | Adverse evidence |
|---|---|---|
| HS-1 | Existing browser gate must pass before optional comparison. Any diagnostic stays outside the staged tree. | Missing or broken candidate cannot suppress a reference failure or block successful staging. No public CI access to private sources. |
| HS-2 | Verify immutable inputs before offline compilation and browser execution. Both clients exercise the same generated tree and pinned Chromium in disposable profiles, with sandbox enabled and external network denied. | Reject an altered driver input, asset drift or a changed test contract. No fallback to an installed browser or an alternative CDP implementation. |
| HS-3 | Both arms exercise keyboard search, first-page destination, heading order and eleven routes at two widths. Require normal candidate shutdown. | Each arm must independently reject a changed heading and a thrown page error in scratch copies. |
| HS-4 | Measure six alternating fresh pairs. Report elapsed launch through exit for each arm. Repeat on the same revision. | Never rank a partial run, failed control, stale tree or missing executable. No cross-engine or production claims. |
