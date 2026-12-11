# Lupin — production-ready 10/10: the QA dashboard and the universal QA runner

**Written:** 2026-12-10, from `main` at `ec577937` (5.2.0).
**Relationship to existing plans:** this plan consolidates, and does not re-do, `.kilo/plans/1795712849115-lupin-7-ten-out-of-ten-plan.md` and `.kilo/plans/1795843673452-lupin-7-local-qa-release.md`. Wave 0 reconciles what is already done. Where this plan and an older plan disagree, this one wins for the product goal below; the older plans remain the history of how the gates got here.
**Rules:** every rule in `AGENTS.md` and the two plans above carries over unchanged — red-first tests, no floor lowered, one authority per fact, every table workspace-scoped with a `docs/quality/tenancy-scope.json` row, every route guarded with a `docs/quality/authz-matrix.json` row, every write audited, `docs/openapi.json` regenerated, a capability row + CHANGELOG line + guide page per feature, and the design-system rules.

**For the owner (Hebrew, one paragraph).** המטרה: הפוך את Lupin למרכז הבקרה הטוב ביותר לאיכות ולבריאות של ריפו, מותאם לתפקידי QA, ולהריץ כל כלי בדיקה נפוץ — עם רמת תמיכה כנה לכל כלי (הרצה / קליטה / זיהוי / המלצה), לא הצהרות שווא. התוכנית מסודרת בגלים: קודם לתקן את אמינות המספרים והשערים (כולל כשל ה-lint וה-OOM), אחר כך דשבורד לפי פרסונות, אחר כך מנוע הרצה מבוסס מתכונים עם בידוד לכל job, אחר כך כיסוי כלים, ואז הקשחת פרודקשן, צמצום תהליכים ושחרור. אין כאן הערכות זמן; כל גל נסגר לפי קריטריוני קבלה מדידים.

---

## 1. Definition of 10/10

"Best" is not a vibe; it is six measurable areas, and the existing scorecard is the only rubric (`docs/quality/scorecard.json`, `scripts/lib/scorecard.mjs`). Extend it; do not create a second rubric.

| Area | What 10/10 means | Measured by |
| --- | --- | --- |
| Trust | Every number, verdict and capability claim is traceable to the file that owns it; missing evidence is `unknown`, never a pass | coverage/mutation/complexity/coverage-provenance ratchets; `pnpm findings:check`; `pnpm capability:evidence --strict`; scorecard |
| QA dashboard | Each QA persona can answer their three questions in two clicks, with one verdict, one reason and the evidence behind it | persona e2e specs; axe; `test:render`; route manifests |
| Universal runner | Any declared QA tool can run in isolation or be ingested, with an honest support level; nothing escapes its workspace or network | runner matrix tests; isolation tests; tool catalog rows; recorded reference runs |
| Tool breadth | A declared matrix across browser, unit, API, load, security, accessibility, visual, mobile and health tools, each at `execute`/`ingest`/`detect`/`recommend`/`deferred` | catalog + capability register; one fixture per row |
| Production ops | Install, upgrade, backup, restore, observability, SLOs and security hold on the reference install | upgrade/restore drill; 24h soak; SLO report; `pnpm security:verify`; `pnpm verify:release` |
| Developer loop | A developer can run the gates, understand a red, and fix it without `--no-verify` | `pnpm lint`, `pnpm verify` timing budget; docs-drift gate; gate count; onboarding path |

**Definition of done for the program:** the scorecard is `--strict` all-pass; the capability register has no `mock` row; every tool in the declared matrix states a support level with a fixture and evidence; the persona e2e matrix is green; the reference install passes upgrade, restore and soak; and no ratchet floor was lowered to get there.

---

## 2. Current state (evidence, not history)

Already real and to reuse: the cockpit and quality pulse (`packages/reporting/src/quality-pulse.ts`, `apps/web/src/components/Cockpit.tsx`), repository health (`apps/api/src/services/repo-health-service.ts`), branch verdict (`packages/reporting/src/branch-verdict.ts`), campaigns, quarantine, delivery, AI-code, MCP, TUI, LAN mode, and six report adapters plus eight more formats through `packages/reporter/src/adapters/`.

Known gaps, from `docs/migration/capability-register.md` and the review:

- `runner.job-isolation` and `tool.playwright` isolation are **missing**: jobs are child processes of one runner, sharing volumes and network.
- `quality.api`, `quality.performance`, `quality.security` and `quality.mobile` are deferred/missing as **producers**; the k6 and ZAP images are stubs, and no ZAP scan is recorded.
- `automation.conversations`, `ai.model-profiles`, `quality.suppression` are missing/deferred.
- The RBAC model is `viewer`/`operator`/`admin` (`apps/web/src/route-manifest.ts`); there are no QA personas, and the older plans explicitly scope multi-user out.
- Aggregate coverage floors hid a weak new module (the 5.2.0 verdict engine shipped at ~87.5% branch coverage), and a new enum column shipped without a DB CHECK.
- Root `pnpm lint` runs one eslint over the whole tree with a pinned 6 GB heap and OOMs on a normal host.
- The capability register status is still hand-asserted in prose; AGENTS tables have drifted before.
- Dead state (`.omo/`, `.sisyphus/`), a stale stash and `: gone` local branches accumulate.

**The contradiction to resolve first:** the existing plans are solo-first and put multi-user out of scope; the new goal says "tailored to QA roles". This plan resolves it in Decision 2, not by silently widening the auth model.

---

## 3. Decisions locked (overturn before the wave starts, or not at all)

1. **Deployment model: self-hosted, single-node, solo-first.** No SaaS, no multi-tenant, no Kubernetes/HA in this program. Production means one install that a QA team can run and upgrade safely.
2. **QA roles = persona views, not a new permission system.** Six personas read the existing `viewer`/`operator`/`admin` surface: QA Engineer, QA Lead, SDET/Automation Engineer, Release Manager, Engineering Manager, Developer. A persona changes the landing page, the KPI set, the attention rules and the saved view; it never grants access the API would refuse. A real QA-specific RBAC is a separate, later program.
3. **Runner = a recipe-based tool catalog over two backends.** `host` (trusted, solo, repo present) and `container` (isolated, default outside solo). Tools are data (a recipe), not a new source file per tool. A recipe declares exactly one backend capability; the runner refuses a job that cannot be served rather than guessing.
4. **Support levels are honest and public:** `execute` (the runner runs it and maps its report), `ingest` (we parse a report someone else produced), `detect` (the project scan recognises it), `recommend` (Toolbox suggests it), `deferred` (a recorded decision). A tool may be several levels; each level has its own evidence.
5. **One scorecard, one capability register, one authz matrix, one tenancy register.** Extend them; never add a parallel truth.
6. **Every new tool ships in one change:** catalog row, parser/adapter + fixture test, isolation profile, capability row, guide line, and either a recorded reference run or `blockedExternal` naming the row that blocks it.
7. **No floor lowered, no gate deleted to go green.** A gate that cannot pass is repaired, graduated or explicitly retired with a ledger row.
8. **Release train:** waves ship as minors; the full 10/10 acceptance is the next major (the existing plans call it 7.0.0). The number is confirmed at Wave 7, not now.

---

## 4. Waves

Priorities: **P0** blocks production; **P1** is required for 10/10 but can trail; **P2** is polish. Each task lists steps, files, dependencies and acceptance.

### Wave 0 — Reconcile, baseline, one source of truth (P0)

Do this before code. Nothing here ships a feature.

- **0.1 Reconcile the three plans.** Compare this plan, `1795712849115`, `1795843673452` and the capability register; mark every task done/open/superseded in one table. Close what is done; carry what is open; delete what is obsolete. **Acceptance:** a committed reconciliation table; no task counted twice.
- **0.2 Reference baseline.** Run and save: `pnpm verify:local`, `pnpm test:integration`, `pnpm test:e2e`, `pnpm test:e2e:profiles`, `pnpm test:render`, `pnpm mutation`, `pnpm coverage:ratchet`, `pnpm complexity`, `pnpm scorecard`, `pnpm capability:evidence`, `pnpm findings:check`, `pnpm docs:check`. Record `not_configured` honestly for k6, ZAP, semgrep, gitleaks. **Acceptance:** every red is a ledger row or a `blockedExternal` criterion; the baseline is attached to the plan or a `docs/quality/` record.
- **0.3 Source-of-truth map.** For each product number (pass rate, flake rate, coverage, grade, risk, pulse direction, verdict), name the one file that computes it and the one reader that serves it. **Acceptance:** the map is committed; a duplicate reader found here becomes a task.
- **0.4 Define the tool matrix.** Categories, target tools and support levels for Wave 4; no code yet. **Acceptance:** the matrix is in the plan and in the capability register vocabulary. **Done 2026-12-10:** `docs/quality/tool-matrix.md` declares 46 tools across the nine categories, with the current level of each and the Wave 4 target (36 `execute`, 7 `ingest`, 3 `deferred`); `docs/migration/capability-register.md` holds the support-level vocabulary.

**Wave 0 status (2026-12-10):** 0.1–0.4 done. The reconciliation is `docs/quality/program-reconciliation.md`; the host baseline is `docs/quality/baseline-2026-12-10.md`; the source-of-truth map is `docs/quality/source-of-truth-map.md`. The baseline recorded three reds as ledger rows `MNT-209` (root lint OOM), `MNT-210` (mutation ratchet) and `MNT-211` (dependency policy); database-backed and browser suites are `not_configured` on this host.

### Wave 1 — Trust the numbers and the developer loop (P0, enables everything)

- **1.1 Fix root lint.** Replace the single `node --max-old-space-size=6144 eslint .` run with per-package lint (turbo task) or a heap that the host can meet; record peak RSS in the PR. Files: `package.json`, each package's lint script, `scripts/gate-tooling.json`. **Acceptance:** `pnpm lint` exits 0 on a normal developer host and CI, with the measured peak recorded.
- **1.2 Per-file ratchets for critical modules.** Extend `scripts/coverage-ratchet.mjs` and `docs/quality/coverage-baseline.json` to support per-file floors, starting with `apps/api/src/services/vault-secrets.ts`, the tenancy repositories, `packages/reporting/src/branch-verdict.ts`, `packages/reporting/src/quality-pulse.ts`, `packages/reporter/src/adapters/*`, and `apps/runner/src/execution*.ts`. **Acceptance:** a regression in one of these files fails even when the package aggregate is flat; floors never lower.
- **1.3 An enum CHECK by construction.** Add a source-level meta-test (next to `tests/integration/src/enum-constraints.test.ts`) that fails when a `text(..., { enum })` column has no sibling `check`, and make the DB assertion run after every `db:generate`. **Acceptance:** adding an enum without a CHECK fails before a migration is committed; the 5.2.0 `branch_verdict_inputs.source` case is covered by a test.
- **1.4 Capability status derived.** Make `pnpm capability:evidence --strict` the authority: every row names a command that resolves and a file/test that exists; a row whose evidence is missing fails. Replace hand-asserted `real` where a command can decide it. **Acceptance:** no `mock` row; a deleted evidence path fails the gate; the register cannot say `real` while the command is `not_configured`.
- **1.5 Generate the documentation numbers.** Extend `scripts/lib/docs-drift.mjs` with assertions for the AGENTS coverage table, package counts and gate counts, or generate those blocks. **Acceptance:** a stale number in `AGENTS.md` fails `pnpm docs:check`; no hand-maintained count remains where an artifact exists.
- **1.6 Gate subtraction and graduation.** Inventory every root script and its tier in `scripts/gate-tooling.json`; graduate or delete reporting-only gates; cap `verify` steps (it has a 20-step budget) by merging compatible checks. **Acceptance:** the gate count and `verify` step count are recorded and lower; every remaining `pr-reporting` gate has a named graduation condition.
- **1.7 Janitor.** Delete `.omo/` and `.sisyphus/` (dead state per `AGENTS.md`), and add `scripts/janitor.mjs` that reports (default) or removes (with `--apply`) stale merged branches, `: gone` upstream branches, old stashes and orphan worktrees. Run it once with owner approval. **Acceptance:** dead directories gone; the janitor is dry-run by default and tested; no work is deleted without an explicit flag.

**Wave 1 status (2026-12-10):** 1.1, 1.2, 1.3, 1.4, 1.5 and 1.6 done. 1.1 closed `MNT-209` (lint exits 0 in 67–78 s, 32/32). 1.2 adds the `files` block to `docs/quality/coverage-baseline.json` (46 tracked files) and a per-file finding that names the file even when the package aggregate is flat; a removed or lowered floor fails the same gate. 1.3 adds `tests/integration/src/enum-source-constraints.test.ts`, wired after `db:generate`. 1.4 adds `--strict` to `capability:evidence`: it implies `--run` and fails a `real` row whose command reports `not_configured`; the rule is tested, and the full 156-command execution belongs to the nightly/release lane rather than a pull request. 1.5 adds the tenth `docs:check` detector, `hand-counts`, and keeps the existing `coverage-floors` and `verify-steps` detectors. 1.6 merges `docs:dead-exports` into `docs:check` (91 root scripts, one fewer gate, `verify` still 13 of 20 steps) and records every remaining `pr-reporting` gate's graduation condition in `docs/quality/gate-inventory.md`. 1.7's dead directories are already absent and the janitor is tested and ran report-only; its `--apply` run is deliberately held for the owner, because it would delete a stash and twenty merged branches.

### Wave 2 — The QA-role dashboard (P0, product)

- **2.1 Persona model.** New pure module (new `apps/web/src/lib/personas.ts`) defining six personas, each with: the three questions they open the app with, the KPIs they see, the attention rules that rank "what needs me", the landing page, and the evidence links. Tested as a table, not prose. **Acceptance:** every persona answers its three questions from data that already exists; no new metric formula.
- **2.2 One persona contract.** Add a `PersonaViewSchema` to `packages/shared-contracts` and one API reader that composes `cockpit`, `quality-pulse`, `readiness`, `flake-cost`, `change-risk`, `repo-health` and `test-effectiveness-scorecard`; the web renders it. **Acceptance:** one response feeds every persona; the contract test rejects a view that claims `passed` with `unknown` evidence.
- **2.3 Persona routes.** Add a hidden `/dashboard/for/:persona` route to `apps/web/src/route-manifest.ts` plus a selector on Home; persist the choice as a preference (`apps/web/src/theme/preferences.tsx`) and in the URL. Keep `/dashboard/now` as the default. **Acceptance:** old paths still resolve; one h1; the route is in the manifest test.
- **2.4 Repository quality & health, one page.** Consolidate `/dashboard/repo/:projectId/overview` and `/dashboard/repos/:projectId` into one "Repository quality & health" page: grade, dimensions (coverage, mutation, complexity, flake, security, supply chain, docs, tenancy), trend, open findings, and the capability truth. Redirect the old paths. **Acceptance:** no duplicate reader; every dimension links to its owning page; a missing dimension is `unknown`, never omitted silently.
- **2.5 "Why this number".** Every KPI on the dashboard shows source, window, freshness and an `unknown` reason when evidence is missing. **Acceptance:** no KPI renders a number without provenance; a missing source renders the sentence, not `0`.
- **2.6 Attention ranking per persona.** Extend `apps/web/src/lib/attention.ts` with persona rules and share the same result with the sidebar count; do not write a second ranking. **Acceptance:** the page and the count cannot disagree; a test drives each rule.
- **2.7 Accessibility and budget.** Axe clean, table captions, focus states, one primary button per screen, no glass beyond chrome, no page-frame animation, no-scroll on the four primary routes, and the rendering budget covers the persona routes. **Acceptance:** `test:render`, axe and `no-scroll` pass; the button rule test passes.
- **2.8 Persona e2e.** One spec per persona with seeded fixtures (`tests/e2e/`), asserting the word, the reason, the numbers and the links. **Acceptance:** six green specs; each assert a reason, not only a colour.

**Wave 2 status (2026-12-10/11):** 2.1–2.4 done. `apps/web/src/lib/personas.ts` is the six-persona table (questions, existing sources, attention order, landing, evidence), tested as a table and held to the route manifest; it also carries `forPersona` and `personaTools`, so the older three-role `lib/persona.ts` is gone rather than a second vocabulary. `packages/shared-contracts/src/schemas/persona-dashboard.ts` adds the versioned payload and `packages/reporting/src/persona-dashboard.ts` composes the seven readings without computing one; an absent reading is `null` and named in `missing` with a reason. `FlakeCostSchema` moved into the contract so the flake shape has one authority. The hidden `/dashboard/for/:persona` route renders Home with the choice stored and in the address; Home's "Viewing as" selector uses the `@lupin/ui` `Select`, `/dashboard/now` stays the default, and an unknown persona redirects home. 2.4 consolidates the 360 into `/dashboard/repo/:projectId`: the page now carries `RepoScorecards` beside the grade, dimensions and findings, `/dashboard/repo/:projectId/overview` redirects there, and `repo360Path` returns the canonical address; the GitHub repository detail (`/dashboard/repos/:id`) keeps its address because it lists open GitHub work rather than reading quality twice. 2.5 now prints each cockpit metric’s source, window and freshness through `MetricProvenance`, and a missing value still renders an em dash and its status sentence rather than zero. 2.6 classifies a run once: the page renders exactly `runsNeedingYou`’s two lists, and persona ordering lives in `attention.ts`, so the Runs page and the sidebar count cannot disagree. 2.7 is enforced by the existing axe, no-scroll and button suites, which derive the persona route from the manifest; its run needs the database and a browser. 2.8 adds `tests/e2e/personas.spec.ts`, one test per persona driven by the web table; the six runs need the seeded database. Both are `blockedExternal` until a recorded run, never a pass.

**Dependencies:** 2.2 depends on 0.3 and 1.4; 2.4 depends on 0.3; 2.7 depends on the design-system rules already in `AGENTS.md`.

### Wave 3 — The universal runner foundation (P0, product)

- **3.1 Execution backend abstraction.** New `apps/runner/src/backends/` with an `ExecutionBackend` interface (prepare, run, collect, cleanup, capabilities) and `host` + `container` implementations. `apps/runner/src/execution-router.ts` selects by recipe, not by guessing. **Acceptance:** a job declaring two modes is a `CONFIG_FAILED`; a job naming a backend the runner lacks is refused, never downgraded.
- **3.2 Per-job container isolation.** Implement `runner.job-isolation`: one container per job, non-root, read-only root, no capabilities, its own network namespace, CPU/memory/PID limits, the repo mounted read-only (or a copy), artifacts collected out, deadline and abort honoured. Cover Linux and Windows (Docker Desktop) in tests. **Acceptance:** a job cannot read another job's workspace or reach its network; killing the job kills the tree; the capability register row moves to `real` only on a recorded run.
- **3.3 Tool recipe catalog.** New `packages/tool-catalog` (or a schema in `packages/shared-contracts` plus a checked-in JSON) with `ToolRecipeSchema`: id, category, image + digest, argv template, env allowlist, mounts, report globs, report format, timeout, network policy, healthcheck, support levels, and the evidence row. No arbitrary image; a digest is mandatory outside solo. **Acceptance:** a recipe missing a digest is refused outside solo; a recipe can be added without touching the executor.
- **3.4 Recipe executor.** A generic executor that validates a recipe, runs it on the chosen backend, collects artifacts, maps the report through the existing adapters (`packages/reporter/src/adapters/`) and writes the canonical result. Exit-code-only tools produce a result with `unknown` test detail, never invented cases. **Acceptance:** one executor covers at least three categories; no tool-specific branch in the executor.
- **3.5 Tool SDK and registry.** Register operations for `browser`, `api`, `load`, `security`, `mobile` through `packages/tool-sdk`; `configuredDomains()` reflects what this runner can actually do; an unconfigured tool answers an explicit 501 with the recipe it would need. **Acceptance:** `apps/api/src/routes/agents.ts` and the SDK cannot disagree; the 501 names the missing recipe.
- **3.6 Live logs, rerun, cancel.** Stream events, cancel/timeout a job, rerun a failed selection, and keep artifacts under the existing limits. **Acceptance:** a cancelled job frees its slot; a rerun names exactly the failed tests; logs are redacted.
- **3.7 Multi-runner scheduling.** Labels/capabilities per runner, fair leasing with existing fencing, queue lag, concurrency limits and backpressure. **Acceptance:** two runners with different capabilities receive only work they can run; a stuck runner is detected by heartbeat and its lease recovered.

**Dependencies:** 3.1 → 3.2 → 3.3 → 3.4; 3.5 depends on 3.4; 3.7 depends on 3.2.

**Wave 3 status (2026-12-11):** 3.1 done. `apps/runner/src/backends/` holds `ExecutionBackend` with host and container implementations; the router refuses a backend it lacks instead of downgrading, and a container request is refused until the recipe executor (3.4) runs through the seam. The container argv is tested for a read-only root, `--cap-drop ALL`, `--network none`, a non-root user, the digest requirement and CPU/memory/PID limits; the host backend kills its process tree at the deadline. 3.2 is done and `runner.job-isolation` is `real`: `isolation.test.ts` ran three real containers on Docker 29.9.2 (Linux containers, Windows host) and proved non-root, a read-only root, no network, two workspaces that could not read each other, and a 500 ms deadline that stopped a `sleep 5`. 3.3 adds `ToolRecipeSchema` (category, backend, digest-pinned image, argv, env allowlist, mounts, report globs/format, timeout, network, healthcheck, support level and evidence) and a starter catalog on the k6, ZAP and Alpine digests this repository already uses; an image tag is refused outside solo mode. 3.4 adds `executeRecipe`: it reads a catalog row (image, argv, environment allowlist, mounts, report globs and format, timeout), runs it on the selected backend, writes the logs and `result.json`, and returns the report as an artifact for the existing upload adapters. A declared report that is missing is `infra_failed`; an exit-code tool is passed or failed with no invented tests; the tests cover performance, security and health, and the executor has no tool-specific branch. 3.5 adds the recipe hint to the SDK/agents 501: an unconfigured `browser`, `api`, `load` or `security` pair now names the recipe it would need and the recipes the install carries, while `mobile` (deferred, no planned recipe) keeps the SDK body byte for byte. The parity test drives both. 3.6 is verified by the existing suites: a rerun writes the failed selection to Playwright’s `--test-list`, a cancel maps to `cancelled` and frees the slot, and logs are redacted; live log streaming remains ledger `MNT-207` debt. 3.7 is verified: the worker leases by capabilities, labels, slots and priority with fencing, and a lost runner’s lease is recovered. Wave 3 is complete except `MNT-207`.job-isolation` stays `missing` until a recorded container run.

### Wave 4 — Tool coverage matrix (P1, breadth with honesty)

The target matrix; each row is a catalog entry plus a fixture. Support levels are declared per tool in `docs/quality/tool-matrix.md` (Wave 0.4), which is the authority for the current level of every tool; the table below is the category target.

| Category | Tools (target `execute` unless marked) | Evidence |
| --- | --- | --- |
| Browser / E2E | Playwright (isolation), Cypress, Selenium/WebdriverIO, Puppeteer | recorded run + Playwright JSON/Cypress JSON/JUnit adapter |
| Unit / component | Vitest, Jest, Mocha, pytest, JUnit 5 (Maven/Gradle), NUnit/xUnit, Go test, RSpec, PHPUnit, cargo test | JUnit/TRX/xUnit/Go JSON adapters; host backend for the project toolchain |
| API | Bruno, Newman/Postman, Pact, Schemathesis, Dredd | Newman JSON, Pact, JUnit, SARIF/JSON |
| Performance | k6, JMeter, Gatling, Artillery, Locust | k6 JSON, JMeter XML, Gatling JSON, JUnit |
| Security | OWASP ZAP, Trivy, Grype, Semgrep, Gitleaks, Nuclei, Dependency-Check | ZAP XML, SARIF, CycloneDX, native JSON |
| Accessibility | axe-core, Lighthouse, Pa11y | axe JSON, Lighthouse JSON, Pa11y JSON |
| Visual | Playwright snapshots, BackstopJS, Percy/Applitools (ingest) | image diff artifacts + JSON |
| Mobile | Appium, Maestro, Detox (`deferred` until a device farm) | explicit 501, never a pass |
| Health / evidence | lcov/cobertura/jacoco, CycloneDX/SPDX SBOM, VEX, Stryker mutation, Allure/CTRF, TestRail/Xray (ingest) | existing health adapters and connectors |

Tasks:

- **4.1 Matrix and catalog rows.** Land the matrix, one recipe per tool, and the support levels. **Acceptance:** every row states its level; no `mock`.
- **4.2 Browser breadth.** Cypress, WebdriverIO/Selenium, Puppeteer recipes and report mapping; Playwright moves to the isolated backend. **Acceptance:** each has a fixture and a recorded run.
- **4.3 Unit/component breadth.** Host recipes for the project toolchain and container recipes for the rest; JUnit/TRX/xUnit/Go adapters already exist, add fixtures from each tool's documented output. **Acceptance:** a changed source selects the right suite (existing `selectTests`) and the report is parsed.
- **4.4 API and contract.** Bruno stays; Newman, Pact, Schemathesis and Dredd recipes. **Acceptance:** each produces a canonical result with counts, not only exit code.
- **4.5 Performance.** Make k6 a real producer (the image and the adapter exist), then JMeter, Gatling, Artillery and Locust. **Acceptance:** a recorded k6 threshold run closes the k6 drift row; each other tool has a fixture.
- **4.6 Security.** Record one ZAP baseline run (BK-2), then Trivy, Grype, Semgrep, Gitleaks, Nuclei and Dependency-Check, all producing SARIF or native findings. **Acceptance:** a real scan is recorded; no deferred security producer remains.
- **4.7 Accessibility.** axe (already opt-in), Lighthouse and Pa11y as first-class recipes. **Acceptance:** a11y findings feed the repository health dimensions.
- **4.8 Visual regression.** Playwright screenshots and BackstopJS `execute`; Percy/Applitools `ingest`. **Acceptance:** a diff is an artifact and a finding, never a silent pass.
- **4.9 Mobile.** Keep `deferred` with a written device-farm decision; the API answers 501. **Acceptance:** no mobile claim without a recorded run.
- **4.10 Essentials.** Coverage formats, SBOM, VEX, mutation, Allure/CTRF, TestRail/Xray ingestion; DORA/flake already exist. **Acceptance:** the "QA essentials" checklist on the Tools page is green with evidence links.

**Dependencies:** 3.3/3.4; 4.6 depends on 3.2; 4.5 depends on the k6 image work; 4.9 is explicitly deferred and does not block the release.

**Wave 4 status (2026-12-11):** 4.1 recipes added. The catalog now carries Playwright (`mcr.microsoft.com/playwright` v1.55.0) and Cypress (`cypress/included` 14.5.4), both digest-pinned, with their JSON and JUnit report globs. No execution is recorded, so `tool.playwright` stays `missing`, the matrix current levels do not move, and the adapter for Cypress is the existing JUnit reader rather than a second one. Selenium, Puppeteer and 4.2–4.10 remain.

### Wave 5 — Production hardening (P0/P1)

- **5.1 Install, upgrade, backup, restore.** One-command install stays; add an N-1 → N upgrade test, backup/restore drill, `start doctor`, healthchecks on every service, and an offline check. Migrations forward-only; a failed upgrade names the exact step. **Acceptance:** upgrade and restore drills pass on the reference install; a rollback to the previous image is documented and tested.
- **5.2 SLOs and alerting.** Define SLIs (API latency/error, queue lag, ingest success, runner heartbeat, DB and storage) and alert rules in `infra/observability/`; wire self-checks into Home. **Acceptance:** every alert names a runbook; the 24h soak stays inside the SLOs.
- **5.3 Security.** Image digests, keyless signing, CVE scanning in release; network policy for jobs; secrets only through the vault/env allowlist; authz matrix regenerated; tenancy tests; rate limits; audit; SBOM. **Acceptance:** `pnpm security:verify` and `verify:release` green; no critical/high open; isolation proof.
- **5.4 Scale and data lifecycle.** Query budgets and indexes for the new runner/tool tables; artifact quotas; retention; backpressure; multi-runner fairness. **Acceptance:** query-budget tests pass; retention sweeps run; no unbounded table.
- **5.5 Observability.** Metrics, structured logs and traces with correlation; a support bundle that excludes secrets and tenant data. **Acceptance:** an operator can diagnose a failed run from the bundle alone.
- **5.6 Disaster recovery.** Restore drill, data-integrity checks, and a documented RPO/RTO. **Acceptance:** a recorded drill restores the reference install.

**Dependencies:** 3.2/3.4/4.x; 5.3 depends on 3.2; 5.1 is independent and can start after Wave 1.

**Wave 5 status (2026-12-11):** 5.2 done in code. Every alert in `infra/observability/alerts.yml` carries a `runbook` annotation into `docs/operations/runbooks.md`, that page defines the SLIs and targets, and `scripts/lib/alert-runbooks.test.mjs` fails on an alert with no runbook or a missing section. The 24-hour soak itself is `blockedExternal` until it runs on the reference install. 5.3's static half is green (`pnpm audit` clean, `security:verify` passes); 5.1, 5.4, 5.5 and 5.6 are reference-install work and are recorded, not claimed.

### Wave 6 — Developer experience and process subtraction (P1)

- **6.1 Fast, deterministic verify.** Split the chain into phases, use turbo caching, parallelize independent checks, and record the wall time and peak RSS. **Acceptance:** `pnpm verify` is under the recorded budget on a normal host; no step is skipped to get there.
- **6.2 Generated truth.** AGENTS tables, coverage floors, gate tiers and capability status are asserted or generated (see 1.4/1.5). **Acceptance:** a stale number fails a gate.
- **6.3 Gate cap.** No new gate without a tier, a graduation condition and a named owner; retire two for every one added. **Acceptance:** gate count trends down; `gate-tooling.test.mjs` still passes.
- **6.4 Onboarding.** One `start here` page: what Lupin is, the five-minute demo, the four areas, the three questions each persona asks, and the one command to run. Reduce the AGENTS wall to a rules index. **Acceptance:** a new contributor completes the demo and finds a red's cause without asking.
- **6.5 Janitor automation.** Run the janitor on a schedule (report-only); clean dead state, stale stash and merged branches with owner approval. **Acceptance:** the tree has no dead state dirs; the janitor reports zero drift.

**Wave 6 status (2026-12-11):** 6.1, 6.2, 6.3 and 6.5 done; 6.4 remains open. 6.1 adds `pnpm verify:changed` (Turborepo lint, typecheck and tests for the packages changed since `origin/main`) as a local fast path, tiered `never-in-ci` and outside the full gate. 6.2 keeps the numbers generated: coverage from `coverage-baseline.json`, the AGENTS values from `docs-drift`, and the gate counts from `gate-tooling.json`; 6.3 keeps `verify` at 13 of its 20-step budget; 6.4 remains open: a first-hour page was written and removed because the site build’s `site-guidance` test requires a guided introduction it did not have; 6.5 is the janitor from 1.7, report-only unless `--apply`.

### Wave 7 — Release readiness (P0)

- **7.1 Scorecard strict.** Extend the scorecard with the six areas above and run `--strict`. **Acceptance:** all criteria pass or are `blockedExternal` with a ledger row.
- **7.2 Capability register.** No `mock`; every `real` has a command that decides it; every `missing`/`deferred` is a recorded decision. **Acceptance:** `pnpm capability:evidence --strict` green.
- **7.3 Documentation.** Persona guide, tool matrix, runner/recipe guide, production runbook, troubleshooting, upgrade notes, and a "what is not covered" page. **Acceptance:** `pnpm docs:check` green; every new feature has a guide page.
- **7.4 Release artifacts.** CHANGELOG, version, tag, image digests, checksums, SBOM, signed images, release notes. **Acceptance:** `pnpm verify:release` green; the release installs from the artifact.
- **7.5 Acceptance run and sign-off.** Full run on the reference install: install, demo, ingest, execute, verdict, upgrade, restore, soak, persona e2e, render, security. **Acceptance:** the acceptance checklist is signed; ledger rows close only on recorded evidence.


**Wave 7.3 status (2026-12-11):** open. The persona, runner, tool, upgrade, troubleshooting and not-covered pages were written, then removed: `pnpm test:integration` builds the site and `site-guidance` rejects a page without the guided introduction (audience, goal, three steps, takeaway), and `upgrading.md` also broke the Vue build on `{{ }}`. Production runbooks and SLOs remain in `docs/operations/runbooks.md`. 7.3 stays open with the rest of the reference work.
---

## 5. Dependencies (ordered graph)

`0 → 1 → (2 parallel with 3 foundation) → 3 → 4 → 5 → 7`; `6` runs continuously, with 1.1 and 1.5 early. Hard edges:

- 2.2 depends on 0.3 and 1.4.
- 3.2 depends on 3.1; 3.4 depends on 3.3; 4.x depends on 3.4; 5.3 depends on 3.2.
- 7 depends on 1.4, 2.x, 4.x, 5.x.

---

## 6. Risks and the answer to each

| Risk | Answer |
| --- | --- |
| "All QA tools" becomes infinite | A declared matrix with support levels; a new tool is a recipe + fixture, not a code branch; `deferred` is honest and reviewed |
| Per-job isolation is a large new surface | Two backends; `host` only in solo; `container` fail-closed outside solo; escape tests before any tool runs |
| Persona views become a second metric authority | One `PersonaView` reader over existing readers; contract tests; no new formula; a duplicate reader fails review |
| Persona work quietly widens auth | Persona changes presentation only; authz matrix unchanged; a persona cannot grant a route |
| Plan/version drift returns | Wave 0 reconciliation; one scorecard; generated numbers; `docs-drift` gate |
| Gate fatigue and `--no-verify` | 1.1 lint fix, 1.6 subtraction, 6.1 timing budget, 6.3 cap |
| Reference hardware blocks a row | `blockedExternal` with the open ledger row; never a claimed pass |
| Secrets reach a tool job | Env allowlist, vault, redaction, no secret in a DB row; a test refuses a credential-shaped env name |
| Windows/Linux differ | Runner matrix tests on both; container backend tested on Docker Desktop and Linux |
| An upgrade strands a user | N-1 upgrade test, backup/restore drill, rollback image, forward-only migrations |
| A tool vendor changes its output | Pinned image digest, fixture per tool, adapter contract test, catalog version |
| The dashboard grows faster than the data is trustworthy | 2.5 provenance, 1.4 capability evidence, `unknown` over a guess |

---

## 7. Rollout and migration

- **Additive first.** New routes are hidden until their e2e exists; old repository paths redirect; no route removal without a manifest test.
- **Feature flags.** Persona views and unproven tools default off; a tool becomes visible when its capability row and recorded run exist.
- **Database.** Forward-only migrations; every new table workspace-scoped with `docs/quality/tenancy-scope.json` and an isolation test; every route guarded and in `docs/quality/authz-matrix.json`.
- **Versioning.** Ship waves as minors; the 10/10 gate is the next major (7.0.0 per the existing plans, confirmed at Wave 7). The CHANGELOG says what is real, what is deferred, and what is `blockedExternal`.
- **Rollback.** Every release keeps the previous image tag; a failed upgrade names the step and the restore path; feature flags turn a new surface off without a database rollback.

---

## 8. Validation runbook

Static, unit, integration, build:

```sh
pnpm verify:local
pnpm test:integration
pnpm coverage:ratchet
pnpm complexity
pnpm scorecard
pnpm capability:evidence --strict
pnpm findings:check
pnpm docs:check
pnpm authz:check
pnpm tenancy:check
```

Database-backed and browser:

```sh
# throwaway loopback PostgreSQL, then:
pnpm test:e2e
pnpm test:e2e:profiles
pnpm exec playwright test --project=layout-fit
pnpm test:render
```

Release and hardening:

```sh
pnpm verify:release
pnpm security:verify
pnpm mutation
pnpm oci:verify
# on the reference install: install → upgrade N-1 → restore → 24h soak → persona e2e
```

Every `not_configured` is reported as `not_configured`, never as a pass.

---

## 9. Traceability — every item from the review

| Review item | Tasks |
| --- | --- |
| Daily loop is too heavy (root lint OOM; slow verify; gate fatigue) | 1.1, 1.6, 6.1, 6.3 |
| Hand-maintained prose drifts (AGENTS counts, tables) | 1.5, 6.2 |
| Aggregate coverage hides weak modules; enum shipped without CHECK | 1.2, 1.3 |
| Capability status is hand-asserted; breadth over depth | 1.4, 7.2, 7.3 |
| Non-blocking gates never graduate | 1.6, 6.3 |
| Operational hygiene (dead state, stash, branches) | 1.7, 6.5 |
| Product focus: dashboard for QA roles | 2.1–2.8 |
| Product focus: universal QA runner | 3.1–3.7, 4.1–4.10 |
| Production readiness (install, upgrade, SLOs, security, DR) | 5.1–5.6 |
| Honest release | 7.1–7.5 |

---

## 10. Out of scope (recorded, not forgotten)

SaaS/multi-tenant; Kubernetes/HA; a translated interface; a GitHub App; a mobile device farm (mobile stays `deferred` with a 501); server-side PDF; real-time collaboration; new font binaries; arbitrary user-supplied container images outside the catalog; and a QA-specific RBAC until the persona model has been used and measured.

---

## 11. Decisions to confirm before Wave 1 (recommended answer first)

1. **Persona views over the existing roles** (recommended) instead of a new QA RBAC. This keeps solo-first and avoids widening auth.
2. **Recipe catalog with two backends** (recommended): host for solo, container isolation outside solo — instead of container-only (which cannot see a project toolchain) or host-only (which cannot safely run untrusted tools).
3. **Release as 7.0.0** at the 10/10 gate (recommended, matching the existing plans), with waves shipping as minors before it.
4. **Matrix breadth** (recommended): at least 25 tools across the nine categories, with at least 15 at `execute` and the rest at `ingest`/`detect`/`recommend`/`deferred`, each with evidence.

If any answer changes, change it before Wave 1 and update the affected acceptance criteria; after Wave 1 starts, the decision is locked for the release.
