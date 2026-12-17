# Findings

<!-- generated: do not edit this block by hand -->

Generated from `docs/quality/findings-ledger.json`. The ledger is a record of
what is _known_ to be wrong, and `pnpm findings:check` fails when a `fixed` row
loses its evidence — so a row here is a claim with a path behind it.

The numbers above are derived. To change one, edit the file this page names as
its source, then run `pnpm site:generate`.

| Status           | Rows |
| ---------------- | ---- |
| `debt`           | 13   |
| `false-positive` | 6    |
| `fixed`          | 381  |
| `open`           | 10   |

## Open (10)

| Band  | Open |
| ----- | ---- |
| Minor | 10   |

| ID          | Band  | Finding                                                                                                  |
| ----------- | ----- | -------------------------------------------------------------------------------------------------------- |
| `RUNTIME-1` | Minor | Node 26 is LTS and the production pins are still on Node 24                                              |
| `DEP-4`     | Minor | TypeScript 7.0.2 is stable and has no Compiler API, so the checker and the linter cannot share a version |
| `DEP-5`     | Minor | PostgreSQL 18 is the correct target and 19 is not available, and 16 is not an exposure while it waits    |
| `MNT-205`   | Minor | The API and the worker have no mutation score                                                            |
| `PERF-2`    | Minor | Home, the landing page, has no rendering ceiling                                                         |
| `SCALE-1`   | Minor | The 24-hour soak has no recorded run against a released image                                            |
| `SCALE-2`   | Minor | The N-1 upgrade has a rehearsal harness and no recorded run for 5.2 to 6.0                               |
| `SCALE-3`   | Minor | A backup and restore drill has a nightly job and no recorded run for a released image                    |
| `IDP-1`     | Minor | No identity provider flow has been recorded against a real OIDC, SAML or SCIM service                    |
| `MNT-216`   | Minor | The Vitest mutation runner never executes static mutants, and reported 961 as Survived                   |

<!-- /generated -->
