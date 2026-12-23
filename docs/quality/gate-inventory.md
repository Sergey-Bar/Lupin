# Gate inventory and graduation conditions — Wave 1.6

**Written:** 2026-12-10. **Authority:** `scripts/gate-tooling.json` holds every tier;
`pnpm verify` chains 14 steps, inside the 20-step budget recorded in the same file. This page
records what each reporting-only gate is waiting on so a green report is never mistaken for a
graduated check.

## The counts

102 root scripts: **48 `pr-blocking`**, **12 `pr-reporting`**, **13 `nightly`**, **10 `release`**,
**19 `never-in-ci`**. No script is unclassified, and the tier audit in
`scripts/lib/gate-tooling.test.mjs` fails if one appears without a tier.

**One gate was merged into another on 2026-12-10:** `docs:dead-exports` ran
`scripts/lib/dead-exports.test.mjs` as its own root script and its own CI step. It is now the sixth
file inside `pnpm docs:check`, and `.github/workflows/docs.yml` runs one step instead of two. The
test file did not move and the assertion did not weaken; the second name and the second process did.

## Reporting-only gates, and what each is waiting on

| Gate                | Why it reports rather than blocks                                                                                                    | Graduation condition                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `security:static`   | `semgrep` and `gitleaks` are not installed in every job image, and an unrun scanner is not a pass                                    | The `security` job installs both, a main run completes with no high-severity finding, and the step loses its host-scanner opt-out |
| `release:readiness` | Needs a completed release train and all blocking ledger rows closed                                                                  | Every `blockedExternal` row has a recorded reference-install run; then the check is `release` and gates `verify:release`          |
| `tools:smoke`       | Needs a live install to probe                                                                                                        | The reference install runs it green; it moves to `nightly`                                                                        |
| `scorecard`         | One criterion is red (`frontend.complexity`, 129 offenders) and five are `blockedExternal`                                           | `pnpm scorecard --strict` reports 60/60 with no `fail`; see Wave 7.1                                                              |
| `review:pr`         | Needs a diff and a model; precision is unmeasured                                                                                    | It runs on every pull request diff for four weeks with a measured false-positive rate, then the tier rises                        |
| `site:doctor`       | It must be able to import the product theme without a build; drift on a host without the site toolchain is not a merge blocker today | All ten checks pass in the `docs` job (not just check 8), then `pr-blocking`                                                      |
| `migrate:plan`      | Needs a legacy SQLite install                                                                                                        | A recorded legacy import plan exists and validates; the script stays a writer                                                     |
| `migrate:validate`  | Validates a plan a person wrote; no plan is in the tree                                                                              | The same recorded plan exists and validates                                                                                       |
| `skill-scan`        | On 2026-10-02 it reported `is_complete: false` at 95.8% coverage over markdown prose, and the baseline is keyed on fingerprints      | A `security` run on main shows `is_complete: true` with no degraded analyzer; then the step drops `continue-on-error`             |
| `deps:policy`       | 26 resolved versions and 14 review dates are stale (`MNT-211`)                                                                       | `pnpm deps:policy` exits 0 after the dependency review; then `pr-blocking`                                                        |

The two others with a recorded ceiling are `mutation:ratchet` (`nightly`, `MNT-210`) and
`test:performance` (`nightly`, needs k6 and a reference host). Neither is in the list above because
their tier is already the honest one; their graduation is a recorded run, not a promotion.

## What was not done

No gate was deleted to make a green number. The one reduction is a merge of two checks over the
same file. `verify` was not grown to the budget, and no `pr-reporting` gate was promoted: each of
the ten above has an unmet condition, and promoting one now would be the "green is permanent and
unenforced" failure the plan names.
