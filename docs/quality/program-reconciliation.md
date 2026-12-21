# Program reconciliation — Wave 0.1

**Written:** 2026-12-10, from `main` at `ec577937` (5.2.0).
**Purpose:** reconcile `.kilo/plans/1795712849115-lupin-7-ten-out-of-ten-plan.md` (plan A) and
`.kilo/plans/1795843673452-lupin-7-local-qa-release.md` (plan B) with
`.kilo/plans/1796021458635-lupin-production-10-10-plan.md` (plan C) and the capability register,
before any Wave 1 code. Where plan C and an older plan disagree, plan C wins for the product goal;
the older plans remain the history of how the gates got here.

**Status vocabulary:** `done` — the artefact exists and the gate that proves it passes; `open` —
carried into exactly one task of plan C; `partial` — the shape landed but a listed part did not;
`superseded` — deliberately replaced, with the replacement named; `blockedExternal` — the harness
exists and only a reference-install run can close it.

## Plan A — "Lupin 7: a 10/10 app that keeps watch" (1795712849115)

Plan A's own Progress section records tasks 1–19 done and task 20 open. The rows below keep that
reading and name the current evidence, or say what moved.

| Task                                                                 | Status  | Evidence / note                                                                                                       | Carried to                                            |
| -------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| A1 scorecard                                                         | done    | `docs/quality/scorecard.json`, `scripts/scorecard.mjs`; `pnpm scorecard` runs                                         | —                                                     |
| A2 drift and two coverage values                                     | done    | `pnpm findings:check` passes; `backend.coverage-standard` is counted and passes                                       | —                                                     |
| A3 run status and audit in one transaction                           | done    | scorecard `backend.run-status-atomic` passes                                                                          | —                                                     |
| A4 complexity split, ceiling 12 → 10                                 | done    | `docs/quality/complexity-baseline.json`; ceiling 10; `pnpm complexity` passes at 129 offenders                        | scorecard `frontend.complexity` (fails on 129) → C7.1 |
| A5 one cursor page + Idempotency-Key                                 | done    | scorecard `backend.pagination-contract` and `backend.idempotent-creates` pass                                         | —                                                     |
| A6 query budgets, execution store measured                           | done    | scorecard `backend.query-budget` and `backend.execution-store-covered` pass                                           | —                                                     |
| A7 image CVE, signing, healthcheck, read-only runner, nightly backup | done    | scorecard criteria `infra.*` are counted and pass                                                                     | —                                                     |
| A8 metrics and alert rules                                           | done    | `apps/api/src/observability/metrics.ts`, `infra/observability/alerts.yml`                                             | —                                                     |
| A9 toolchain majors and mutation spike                               | done    | mutation baselines for five packages; ledger `MNT-90` debt names the upstream patch                                   | app mutation `MNT-205` → C7.1                         |
| A10 Jira/Signal 429, MCP tests, Jira guide                           | done    | scorecard `integrations.*` are counted and pass                                                                       | —                                                     |
| A11 eight report formats                                             | done    | scorecard `integrations.dotnet-formats`, `bdd-formats`, `more-formats` pass                                           | —                                                     |
| A12 runner presets, ZAP producer, live logs, rerun                   | partial | `apps/runner/src/zap-execution.ts` and `rerun-selection.ts` exist; live logs remain `MNT-207`; no ZAP run is recorded | live logs → C3.6; recorded ZAP run → C4.6             |
| A13 failure analyzer                                                 | done    | `packages/reporting/src/run-analysis.ts`; writer for correlations remains ledger `C-6`                                | —                                                     |
| A14 quality pulse                                                    | done    | `packages/reporting/src/quality-pulse.ts`                                                                             | —                                                     |
| A15 pulse on Home, timeline, notice, briefing, budget                | partial | Home pulse is mounted in `apps/web/src/components/Cockpit.tsx`; Home's rendering ceiling is `PERF-2`                  | C2.7 and C7.1                                         |
| A16 self-checks                                                      | done    | `packages/reporting/src/self-checks.ts`                                                                               | —                                                     |
| A17 shared states, split components, glossary, bundle budget         | done    | scorecard `frontend.shared-states`, `ux.glossary`, `frontend.bundle-budget` pass                                      | —                                                     |
| A18 timed usability, UI-1                                            | done    | scorecard `ux.task-scenarios` and `ux.route-states` pass                                                              | —                                                     |
| A19 doctor, upload snippet, demo, five-minute guide                  | done    | scorecard `setup.*` are counted and pass                                                                              | —                                                     |
| A20 rescore and graduate the scorecard                               | open    | `pnpm scorecard` is still `pr-reporting`; frontend 8.0                                                                | C1.6, C7.1                                            |

**Blocked outside the code, unchanged:** `DEP-5` (PostgreSQL 18), `RUNTIME-1` (Node 26), `BK-2`
(ZAP), `MNT-205` (app mutation), `PERF-2` (Home rendering ceiling). Each is `blockedExternal` in
the scorecard and stays open until a recorded reference run.

## Plan B — "a local QA release that answers one question" (1795843673452)

Most of plan B landed. The rows below mark what moved, what is open, and the two places plan C
replaces a plan B decision.

| Task                                       | Status     | Evidence / note                                                                                                                                                                                             | Carried to       |
| ------------------------------------------ | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| B-W0.1 static baseline                     | superseded | replaced by the Wave 0.2 baseline in `docs/quality/baseline-2026-12-10.md`                                                                                                                                  | C0.2             |
| B-W0.2 database-backed suites              | open       | `pnpm test:e2e`, `test:e2e:profiles` and `layout-fit` need a throwaway PostgreSQL; Docker is present, no run is recorded here                                                                               | C0.2, C5.1, C7.5 |
| B-W0.3 record `not_configured`             | done       | ledger `BK-2` and the scorecard's `blockedExternal` rows                                                                                                                                                    | —                |
| B-1.1 one local-mode authority             | done       | `localOnly` in `packages/config/src/config.ts`; `apps/api/src/startup-policy.ts` refuses the configured integrations                                                                                        | —                |
| B-1.2 navigation tells the truth           | done       | `localHidden` in `apps/web/src/route-manifest.ts`                                                                                                                                                           | —                |
| B-1.3 host runner the install can start    | partial    | `--with-runner` is in `infra/release/start.sh` and `start.ps1`; `scripts/lib/release-bundle.mjs` does not include a `runner/` folder; guide exists                                                          | C5.1             |
| B-1.4 setup registers the local repository | open       | no `LUPIN_REPO_PATH` handling in `apps/web`; `SetupWizard.tsx` only prints the CLI hint                                                                                                                     | C5.1             |
| B-2.1 campaign contract and verdict        | done       | `packages/shared-contracts/src/schemas/campaign.ts`, `packages/reporting/src/campaign.ts`                                                                                                                   | —                |
| B-2.2 persistence                          | done       | `packages/db/drizzle/0067_run_campaigns.sql`; `run_campaigns` rows in `docs/quality/tenancy-scope.json`                                                                                                     | —                |
| B-2.3 campaign API                         | done       | `apps/api/src/routes/campaigns.ts`; authz rows are current                                                                                                                                                  | —                |
| B-2.4 campaign web                         | done       | `apps/web/src/routes/dashboard/runner-page.tsx`, `ConfirmCampaign.tsx`, `campaign-page.tsx`                                                                                                                 | —                |
| B-3.1 one quality report model             | done       | `packages/reporting/src/quality-report.ts`                                                                                                                                                                  | —                |
| B-3.2 three renderings                     | done       | `report-html.ts`, `report-csv.ts`, `report-json.ts`                                                                                                                                                         | —                |
| B-3.3 routes and export UI                 | done       | `apps/api/src/routes/report.ts`; `apps/web/src/components/ExportMenu.tsx`                                                                                                                                   | —                |
| B-4.1 Instrument tokens                    | superseded | the shipped identity is the later one in `packages/ui/src/tokens/theme.css` (Lupin violet, design language v2 in `AGENTS.md`), not the amber Instrument                                                     | —                |
| B-4.2 frame and core journeys              | done       | `SideNav.tsx`, `kit.tsx`, `Hero` in `@lupin/ui`                                                                                                                                                             | —                |
| B-4.3 state matrix UI-1 (b)                | partial    | `docs/quality/state-matrix.json` is generated from the manifest and decided by `tests/e2e/accessibility/routes.spec.ts`; the node:test that fails when the matrix and the manifest disagree was never added | C2.7             |
| B-4.4 re-measure                           | partial    | rendering budget is recorded and `pr-blocking`; Home remains `PERF-2`; bundle budget gate exists                                                                                                            | C2.7, C7.1       |
| B-5 release 7.0.0                          | superseded | plan C ships waves as minors and makes the 10/10 gate the next major (7.0.0 confirmed at C Wave 7); the root remains 5.2.0 until then                                                                       | C8 / C7.4        |

**Plan B's two deliberate reversals:** the Instrument identity (B-4.1) was superseded by the
shipped design language rather than carried; and the local-only enforcement (B-1.1) stays in the
tree while plan C adds persona views over the same `viewer`/`operator`/`admin` surface, so the
solo-first decision is not widened into a second permission system (plan C decision 2).

## Plan C — Wave 0 artefacts

| Task                                | Status             | Artefact                                                                                            |
| ----------------------------------- | ------------------ | --------------------------------------------------------------------------------------------------- |
| C0.1 reconciliation                 | done               | this file                                                                                           |
| C0.2 reference baseline             | done for this host | `docs/quality/baseline-2026-12-10.md`; database-backed and browser suites recorded `not_configured` |
| C0.3 source-of-truth map            | done               | `docs/quality/source-of-truth-map.md`                                                               |
| C0.4 tool matrix and support levels | done               | `docs/quality/tool-matrix.md`; vocabulary added to `docs/migration/capability-register.md`          |

## What plan C carries, and where

Every open or partial row above maps to exactly one plan C task group, so no item is counted twice:

| Open item                                                                                          | Plan C task           |
| -------------------------------------------------------------------------------------------------- | --------------------- |
| Root lint OOM (measured in the baseline)                                                           | C1.1                  |
| Aggregate coverage hides a weak module                                                             | C1.2                  |
| Enum shipped without a CHECK                                                                       | C1.3                  |
| Capability status hand-asserted                                                                    | C1.4, C7.2            |
| Hand-maintained AGENTS numbers                                                                     | C1.5, C6.2            |
| Reporting-only gates never graduate                                                                | C1.6, C6.3            |
| Dead state, stale stash, `: gone` branches                                                         | C1.7, C6.5            |
| QA personas and their dashboard                                                                    | C2.1–C2.8             |
| Per-job isolation, backends, recipes, executor, SDK, logs, scheduling                              | C3.1–C3.7             |
| Tool breadth: browser, unit, API, load, security, a11y, visual, mobile, essentials                 | C4.1–C4.10            |
| Install/upgrade/backup/restore, SLOs, security, scale, observability, DR                           | C5.1–C5.6             |
| Fast verify, generated truth, gate cap, onboarding, janitor                                        | C6.1–C6.5             |
| Scorecard strict, register evidence, docs, release, acceptance run                                 | C7.1–C7.5             |
| Plan A residual: 129 complexity offenders, `MNT-205`, `PERF-2`                                     | C7.1                  |
| Plan A residual: live logs and recorded ZAP run                                                    | C3.6, C4.6            |
| Plan B residual: runner in the bundle, setup repo detection, state-matrix gate, DB-backed baseline | C5.1, C2.7, C0.2/C7.5 |

## Plan D — 6.0 GA closure (2026-12-15)

`.kilo/plans/1797312276629-lupin-6-ga-closure.md` supersedes plan C's wave order for `6.0.0`. It
keeps plan C's product scope: the QA gaps, Liquid Glass v5, the PWA and the parity pack. This
section is the reconciliation plan D's H1 asks for: every item above that is still open or partial,
and every open or `debt` row of `docs/quality/findings-ledger.json`, maps to exactly one task of
the H/Q/D/P/X/R gates. An item appears once. A row marked `done` above keeps the evidence it
already names and is not counted again here. The C task IDs in the tables above remain the history
of how the gates got here; for an item still open, the plan D task below is the authority.

| Open item                                                                       | Recorded in                                          | One plan D task |
| ------------------------------------------------------------------------------- | ---------------------------------------------------- | --------------- |
| Live logs on a running job, already fixed                                       | plan A12 (partial), ledger `MNT-207` (fixed)         | H3              |
| No recorded ZAP scan                                                            | plan A12 (partial), ledger `BK-2` (debt)             | H3              |
| Home has no rendering ceiling                                                   | plan A15 and B-4.4 (partial), ledger `PERF-2` (open) | D3              |
| Scorecard is still reporting-only                                               | plan A20 (open)                                      | R3              |
| `frontend.complexity` fails on the recorded offender count                      | ledger `Q-1` (debt)                                  | H5              |
| No database-backed baseline was recorded here                                   | plan B-W0.2 (open)                                   | H1              |
| Product E2E at its raised ceiling                                               | plan D current state                                 | H4              |
| `test:integration` and `site-doctor` re-walk the tree per process               | plan D current state, ledger `D-4` (debt)            | H4              |
| The real-k6 tests can exhaust their 60 s budget under full-tree concurrency     | ledger `MNT-215` (debt)                              | H4              |
| The release bundle carries no runner                                            | plan B-1.3 (partial)                                 | R1              |
| Setup does not select projects or tools                                         | plan B-1.4 (open)                                    | Q6              |
| The state matrix has no node:test that fails on drift                           | plan B-4.3 (partial)                                 | D1              |
| `packages/shared-contracts` mutation below its floor                            | ledger `MNT-210` (open)                              | H3              |
| No API mutation score                                                           | ledger `MNT-205` (open; worker 76.96 recorded)       | H3              |
| StrykerJS runs no test against a mutant on Vitest 5                             | ledger `MNT-90` (debt)                               | H3              |
| Pooled eval attempts overstate the comparison                                   | ledger `W7-22` (debt)                                | H3              |
| Boot-time vault rotation re-seals the default workspace only                    | ledger `W7-23` (debt)                                | H3              |
| Node 26 is LTS and the tree is still pinned to 24                               | ledger `RUNTIME-1` (open)                            | H4              |
| PostgreSQL 18 waits on the RF-5 rehearsal                                       | ledger `DEP-5` (open)                                | H4              |
| TypeScript 7 waits on typescript-eslint                                         | ledger `DEP-4` (open)                                | H4              |
| `eslint-plugin-jsx-a11y` minimatch override                                     | ledger `MNT-169` (debt)                              | H4              |
| The picomatch ReDoS has no patched release                                      | ledger `REL-6` (debt)                                | H4              |
| `skill-scan` never ran in CI                                                    | ledger `MNT-30` (debt)                               | H4              |
| Dependency-Check needs an NVD API key                                           | ledger `MNT-213` (debt)                              | R2              |
| A third of the dashboard schema has no reader                                   | ledger `C-6` (debt)                                  | Q5              |
| The Quality Index routes have no rendering ceiling                              | ledger `MNT-214` (debt)                              | D6              |
| The capability register describes the QA surfaces as they were before the waves | plan D current state                                 | H2              |

**What this does to the ledger.** `MNT-207` and `MNT-211` stay closed: H3 re-checks that their
evidence paths still exist. `PERF-2`, `MNT-205`, `RUNTIME-1`, `DEP-5` and `DEP-4` remain open
under plan D's decision 2 until their named measurement runs; none is claimed green. Every debt
row keeps its owner and removal condition, so none becomes an unexplained defect.

## Plan E — the five GA releases of 6.x (2026-12-16)

`.kilo/plans/1797333974632-lupin-6-five-ga-releases.md` (plan E) supersedes the **numbering** of
`.kilo/plans/1797071604854-five-major-versions-6-10-plan.md` for this release line: the five majors
are re-cut as 6.0.0 through 6.4.0, and there is no 7.0 release inside the programme. Plan D's gate
letters (H/Q/D/P/X/R) are unchanged, so a task below names the plan D gate it executes and the
ledger row it moves. An item appears once; the C and D tables above remain the history, and for an
item still open, the plan E slice is the authority.

| Plan E slice                     | Executes    | Moves / records                                                                                                     | Evidence                                                                                          |
| -------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 6.0-a H3                         | H3          | `MNT-210` fresh mutation run; `MNT-205` nightly lane; `SCALE-1`, `SCALE-2`, `SCALE-3`, `IDP-1` recorded as external | `packages/shared-contracts/reports/mutation/mutation.json`; `docs/quality/mutation-baseline.json` |
| 6.0-b H4                         | H4          | `RUNTIME-1`, `DEP-4`, `DEP-5` stay open with their commands; open dependency PRs                                    | PR list in plan E §5.2, no ledger row until a PR is rebased and reproduced                        |
| 6.0-c H4                         | H4          | E2E split, `site-doctor` reuse, integration cap; `D-4`                                                              | before/after runtimes recorded in the PR                                                          |
| 6.0-d H5                         | H5          | `Q-1` complexity, the encoding gate (this commit), janitor, stale docs and dead exports                             | `scripts/lib/encoding-integrity.mjs`; `docs/quality/complexity-baseline.json`                     |
| 6.0-e H6                         | H6          | query/index/render budgets; `MNT-214`, `PERF-2` remain external                                                     | index migrations and a recorded reference run                                                     |
| 6.0-f release                    | R3, R5, M9  | `6.0.0`, SBOM, checksums, signed images, offline bundle and egress test                                             | release notes; `pnpm verify:release`                                                              |
| 6.1 Q1, Q2, X4, D1–D3            | Q, X, D     | visual review, share links, proof bundle, design v5 tokens                                                          | e2e and proof verify                                                                              |
| 6.2 Q3, Q4, X5, X7, D4           | Q, X, D     | the remaining `mock` capability becomes `real`; model approval; cited answers                                       | capability register                                                                               |
| 6.3 P1–P5, X2, X8, X9, Q5, D4/D5 | P, X, Q, D  | PWA approvals, trace viewer, collaboration, search, dashboards                                                      | mobile and accessibility e2e                                                                      |
| 6.4 X1, X3, X6, Q6, R1/R2/R4/R5  | X, Q, R, H6 | impact, imports/exports, gate-as-code, first run, scale proof                                                       | import fixtures; reference-install transcript                                                     |

**The numbering rule.** A row that plan D recorded as "C7.1" or "H3" keeps that ID in history; a
new slice ID never renames it. Where plan E re-cuts a plan D item, the plan E row says which gate
it executes. The old 7.0/8.0 themes (analysis depth, manual collaboration, imports) fold into
6.2–6.4; the old 9.0/10.0 postures (multi-workspace volume, plugin marketplace) are deferred
beyond 6.4 with an ADR named in plan E §10.

**What this adds to the ledger.** Four rows now record checks that were only named in prose:
`SCALE-1` (24-hour soak), `SCALE-2` (N-1 upgrade for 5.2 to 6.0), `SCALE-3` (backup and restore
drill on a released image) and `IDP-1` (one real OIDC/SAML/SCIM flow). Each carries an owner, the
reference command or procedure, and a removal condition naming a thing that could happen. Each is
`open`, so none can be read as a pass. `PERF-2` now names its exact command as well.

## Measured runtimes (2026-12-17, corrected 2026-12-18)

The suite was measured three times at Node's default file concurrency — 1,176 tests and 0
failures each, in 261 s, ~200 s and 223 s — against 57 m 28 s with `--test-concurrency=1`.
A later full run at default concurrency **failed four `site-doctor` check-8 tests** that pass
when the site tests run alone, so the flag's condition was met in the opposite direction: the
site fixtures do not tolerate sharing a process with the rest of the suite.

`test:integration` is now two invocations. The site tests keep `--test-concurrency=1`; the
gate meta-tests run at the default and keep the measured speed. `D-4` stays a debt row for the
site group and records the collision.
