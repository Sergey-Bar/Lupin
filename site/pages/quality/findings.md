# Findings

<!-- generated: do not edit this block by hand -->

Generated from `docs/quality/findings-ledger.json`. The ledger is a record of
what is _known_ to be wrong, and `pnpm findings:check` fails when a `fixed` row
loses its evidence — so a row here is a claim with a path behind it.

The numbers above are derived. To change one, edit the file this page names as
its source, then run `pnpm site:generate`.

| Status           | Rows |
| ---------------- | ---- |
| `debt`           | 12   |
| `false-positive` | 6    |
| `fixed`          | 389  |
| `open`           | 5    |

## Open (5)

| Band  | Open |
| ----- | ---- |
| Minor | 5    |

| ID        | Band  | Finding                                                                                                  |
| --------- | ----- | -------------------------------------------------------------------------------------------------------- |
| `DEP-4`   | Minor | TypeScript 7.0.2 is stable and has no Compiler API, so the checker and the linter cannot share a version |
| `MNT-205` | Minor | The API and the worker have no mutation score                                                            |
| `SCALE-2` | Minor | The N-1 upgrade has a rehearsal harness and no recorded run for 5.2 to 6.0                               |
| `SCALE-3` | Minor | A backup and restore drill has a nightly job and no recorded run for a released image                    |
| `MNT-216` | Minor | The Vitest mutation runner never executes static mutants, and reported 961 as Survived                   |

<!-- /generated -->
