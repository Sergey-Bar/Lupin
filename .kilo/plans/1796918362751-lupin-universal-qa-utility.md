# Lupin 7 — the universal QA utility: 46 tools, one command, one verdict

**Written:** 2026-12-11, from `main` at `5f787e67` (5.2.0, `pnpm verify:local` green).
**Relationship to the existing plan:** this plan absorbs the remaining Waves 4–7 of
`.kilo/plans/1796021458635-lupin-production-10-10-plan.md` and adds the utility layer that makes
Lupin a daily tool rather than a dashboard. It does **not** re-do Waves 0–3, 5.2 or 6; those are
already in the tree. Where this plan and the older one disagree, this one wins for the product
goal; the older plan remains the record of the trust work.

**Rules:** every rule in `AGENTS.md` carries over — red-first tests, no ratchet floor lowered, one
authority per fact, every workspace-scoped table in `docs/quality/tenancy-scope.json`, every route
guarded and in `docs/quality/authz-matrix.json`, every write audited, `docs/openapi.json`
regenerated, a capability row + CHANGELOG line + guide page per feature, and the design-system
rules. A support level is never raised without a recorded run.

---

## 1. North star

**`lupin run` in any repository: detect the stack, run the tools it finds in isolation, and print
one verdict with the evidence behind it.** No account, no cloud, no config file required. The
dashboard is the same evidence, opened in a browser. `lupin check` and the CI reporter remain the
ingest path for reports produced elsewhere.

The utility wins on five things at once, which is what "10 levels above today" means:

1. **Breadth with proof** — all 46 declared tools supported; 36 actually `execute` from a
   digest-pinned recipe with a recorded run; 7 `ingest`; 3 `deferred`.
2. **One command, mixed stack** — Playwright + pytest + k6 + ZAP in one run, one verdict.
3. **Honest evidence** — a missing reading is `unknown` with a reason, never a zero; every number
   names its source, window and freshness.
4. **Local-first and offline after pull** — loopback by default, no outbound in the run phase.
5. **Install in minutes** — `npx` CLI, or a compose bundle; `lupin doctor` says what is missing.

## 2. Locked decisions

| Decision | Locked answer | Why |
| --- | --- | --- |
| Product shape | Solo local-first utility; `lupin` CLI + local dashboard; no account | Matches the current security model (`ACCESS_CONTROL=open` only on loopback, LAN opt-in) |
| Team | LAN read-only later; no RBAC in this plan | Keeps the MVP on runner breadth and UX |
| Hero workflow | `lupin run` auto-detect + execute; `lupin check` for ingest | The runner is the new capability; ingest already exists |
| Breadth | All 46 supported at the highest honest level: 36 execute, 7 ingest, 3 deferred | The matrix in `docs/quality/tool-matrix.md` is the authority; no row claims a level it cannot prove |
| Isolation | Container per job by default; host backend only when a recipe names it | `runner.job-isolation` is already `real` |
| Network | `none` in the run phase; `internal`/`egress-allowlist` only when the recipe declares it | A scan or load test needs a target; everything else does not |
| Workspace | Per-job copy by default; read-only mount only when a recipe declares it cannot write | Tests write reports; a copy prevents cross-job interference |
| Evidence pipeline | Runner posts reports to the local API; the existing adapters produce `RunResult` | One adapter authority; `lupin check` stays serverless |

## 3. Definition of done

- **Matrix:** 46 rows; 36 `execute`, 7 `ingest`, 3 `deferred`; every row carries a recipe, a
  fixture or connector, and a recorded run; `pnpm capability:evidence --strict` green; no `mock`.
- **One command:** `lupin run` on the fixture repository (JS + Python + k6 + ZAP) produces one
  verdict, one HTML report and one JSON result, with no `lupin.yaml`.
- **Isolation:** a job cannot read another job's workspace or reach the network in the run phase;
  non-root; read-only root; deadline kills the container.
- **Offline:** after `lupin tools pull`, a run completes with no outbound network; a missing image
  is an explicit failure naming the pull command, never a pass.
- **Install:** a clean Windows and a clean Linux host reach the first verdict from the published
  artifact; `lupin doctor` explains every missing prerequisite.
- **Trust:** `pnpm verify` green; scorecard `--strict` all-pass; no open Blocker/Critical; every
  ledger row is fixed or `blockedExternal` with a recorded reason.

## 4. Architecture (the parts that must change)

### 4.1 Recipe v2

Extend `packages/shared-contracts/src/schemas/tool-recipe.ts` — it is already the one authority:

- `setup`: optional argv run once per `cacheKey` (dependency install) in `egress-allowlist`.
- `cacheKey`: lockfile/glob list whose hash names the cache volume.
- `workspace`: `copy` (default) or `readonly`.
- `limits`: cpus/memoryMb/pids, with the plan defaults.
- `version`: the tool version the recipe was recorded against.
- `suite`: optional argv override for a project's own test command.
- `network`: already declared; the backend must enforce it (today it hardcodes `none`).

### 4.2 Backend

`BackendRunRequest` gains `network` and `workspaceMode`; `ContainerBackend` maps them to Docker:

- `none` → `--network none`; `internal` → a per-job bridge with no route out; `egress-allowlist`
  → the allowlist proxy/network.
- `copy` → the executor copies the workspace into the job dir and mounts it writable at `/work`;
  `readonly` → today's read-only mount.
- Setup phase: the same container with `egress-allowlist`, writing only to `/cache`.
- The argv is still never a shell string; limits and digest rules are unchanged.

### 4.3 Executor v2

`apps/runner/src/recipe-executor.ts` becomes prepare → setup (cache miss) → run → collect → parse:

- Validate the recipe and the digest; resolve mounts and the network.
- Compute the cache key; run `setup` only on a miss.
- Run the recipe with the job workspace; collect report globs and logs.
- Parse the report through the existing adapters (one registry, shared with upload) into
  `RunResult`; exit-code-only tools produce `unknown` test detail, never invented cases.
- Post the result to the local API (or write a local result for `--no-upload`), preserving the
  existing canonical result boundary.
- Emit log and state events for the live view; honour cancel/abort.

### 4.4 Service and CLI

- API: `POST /api/v1/runs/plan`, `POST /api/v1/runs` (recipe set), `GET /api/v1/runs/:id/logs`
  (SSE), `POST /api/v1/runs/:id/cancel`, `POST /api/v1/runs/:id/rerun-failed`; all viewer/
  operator guarded, authz matrix rows, OpenAPI regenerated.
- CLI: `lupin run` (plan, `--yes`, `--recipe`, `--exclude`, `--offline`, `--json`, `--no-upload`),
  `lupin tools` (levels, last run, pull), `lupin tools pull`, `lupin doctor`, `lupin open`.
- Exit codes: `0` pass, `1` test failure, `2` not configured/unavailable, `3` infrastructure.

### 4.5 Dashboard

- **Run** page: the plan, live logs, per-tool state, the verdict, evidence links.
- **Tools** grid: all 46 rows with level, version, last run, pull action, and the reason a tool is
  ingest/deferred.
- Home: a "Run everything" action for the project; persona views rank the result.
- Repository health: dimensions fed by the recorded tool results; unknown stays unknown.

## 5. Phases

Every phase ends with `pnpm verify` green and a recorded transcript in the phase's evidence path.

### Phase 1 — Recipe v2, backend network/cache, executor v2

- [x] Extend `ToolRecipeSchema` with `setup`, `cacheKey`, `workspace`, `limits`, `version`, `suite`.
- [x] Enforce `network` and `workspaceMode` in the host and container backends.
- [x] Add the cache volume and the setup-on-miss rule; refuse a setup that writes outside `/cache`.
- [ ] Executor: prepare → setup → run → collect → parse; share the adapter registry with upload.
- [ ] Fixtures and recorded runs for k6, ZAP and a browser tool.
- **Acceptance:** a setup-installed dependency is reused on the second run; `none` cannot reach a
  local server; `egress-allowlist` can; a missing report is `infra_failed`; exit-code-only is
  passed/failed with unknown detail.

### Phase 2 — Service and CLI skeleton

- [ ] API routes for plan/execute/logs/cancel/rerun; guards; authz; OpenAPI.
- [ ] SSE log stream with redaction and the existing event/outbox semantics.
- [x] `lupin run` plan preview, confirmation, execution and verdict; `--json`; exit codes.
- [x] `lupin doctor` and `lupin tools` (levels from the catalog).
- **Acceptance:** `lupin run --dry-run` prints the plan for a fixture repo; a run streams logs and
  can be cancelled; a cancelled job frees its slot; a rerun names exactly the failed tests.

### Phase 3 — All 46 at their honest level

Use `docs/quality/tool-matrix.md` as the authority; do not restate it here. Each row gets a
recipe/connector, a fixture, and a recorded run before its level moves.

- [ ] **Browser (4 execute):** Playwright (isolated), Cypress, Selenium/WebdriverIO, Puppeteer.
- [ ] **Unit (10 execute):** Vitest, Jest, Mocha, pytest, JUnit 5, NUnit/xUnit, Go test, RSpec,
      PHPUnit, cargo test.
- [ ] **API (5 execute):** Bruno, Newman, Pact, Schemathesis, Dredd.
- [ ] **Performance (5 execute):** k6, JMeter, Gatling, Artillery, Locust.
- [ ] **Security (7 execute):** ZAP, Trivy, Grype, Semgrep, Gitleaks, Nuclei, Dependency-Check.
- [ ] **Accessibility (3 execute):** axe-core, Lighthouse, Pa11y.
- [ ] **Visual (2 execute, 1 ingest):** Playwright snapshots, BackstopJS; Percy/Applitools ingest.
- [ ] **Health/evidence (6 ingest):** lcov/Cobertura/JaCoCo, CycloneDX/SPDX, VEX, Stryker,
      Allure/CTRF, TestRail/Xray.
- [ ] **Mobile (3 deferred):** Appium, Maestro, Detox; explicit 501 with the reason.
- [ ] Toolchain images: node, python, java, dotnet, go, ruby, php, rust, browsers, api, perf,
      security; digest-pinned, SBOM'd and scanned.
- **Acceptance:** the matrix audit reports 36/7/3; every execute row has a recorded run; every
  ingest row has a fixture; the three deferred rows answer 501 and are not counted as passes.

### Phase 4 — Detection, planning and scheduling

- [x] Extend `packages/projects` to map detected ecosystems/tools to recipes and a run plan.
- [ ] `lupin.yaml` (optional): pin/exclude recipes, set env vars, choose the project; schema-tested.
- [ ] Impact selection (`selectTests`) narrows unit/e2e where the change allows it; the plan says
      what was narrowed and why.
- [ ] Parallel execution with per-runner limits; dependency order (setup before run); queue lag.
- **Acceptance:** two runners with different capabilities receive only work they can run; a
      no-config repo gets a sensible plan; an excluded tool is named as excluded.

### Phase 5 — Dashboard and evidence

- [ ] Run page (plan, logs, results, verdict) and Tools grid (46 rows, levels, last run, pull).
- [ ] Home "Run everything"; persona ordering; repository-health dimensions from tool results.
- [ ] Provenance on every number; unknown reasons; no zero for missing evidence.
- [ ] axe, no-scroll, one-primary, motion and render budgets for the new pages.
- **Acceptance:** axe/no-scroll green; one primary per screen; `test:render` within budget; a
      persona can answer its three questions in two clicks.

### Phase 6 — Distribution and first-run

- [ ] `npx` CLI package; compose bundle for the service; `lupin up`/`lupin open`.
- [ ] `lupin tools pull` with digests and progress; offline run after pull.
- [ ] Clean Windows and clean Linux install runs: install → doctor → pull → run → verdict.
- [ ] Upgrade from the previous minor; migrations forward-only; backup/restore documented.
- **Acceptance:** the clean-host transcript is recorded; a missing image is an explicit failure;
      no outbound after pull; the previous install upgrades without data loss.

### Phase 7 — Trust, evidence and release

- [ ] Matrix audit script: every row has a level, recipe/connector, fixture and evidence; fails on
      a missing row, an unproven level or a lower count.
- [ ] Capability evidence `--strict` in nightly/release; close or record every open ledger row:
      `RUNTIME-1` (Node 26 verify + smoke), `DEP-4`, `DEP-5`, `MNT-205`, `MNT-207`, `MNT-210`,
      `PERF-2`. A row is fixed on a recorded run or `blockedExternal` with the reason; it is not
      left silently open, and a toolchain image stays on its verified Node version until then.
- [ ] Scorecard `--strict` all-pass; no open Blocker/Critical.
- [ ] Guide pages that pass the site's guided-introduction convention (audience, goal, three
      steps, takeaway, visual); docs:check green.
- [ ] Release the major (the existing plan calls it 7.0.0) from the artifact.
- **Acceptance:** the release artifact installs and runs the fixture repo; all gates green; the
      matrix audit and the capability register agree; no unverified claim.

## 6. Failure modes and mitigations

| Failure | Mitigation |
| --- | --- |
| 36 integrations become shallow | Every `execute` row needs a recipe, a fixture and a recorded run before its level moves; the matrix audit fails otherwise |
| Docker absent on the host | Run host recipes that are installed; list container tools as `not_configured` with the reason and the `doctor` fix; never a pass |
| Setup needs the network | Setup runs only in `egress-allowlist`, writes only to `/cache`, keyed by lockfile hash; the run phase is `none` |
| A tool writes into the repo | Per-job workspace copy by default; `readonly` is an opt-in recipe field |
| Windows path/permission drift | Every backend and CLI path tested on Windows; POSIX-only recipes are refused with a reason |
| Image supply chain | Digest-pinned images, SBOM + Trivy in CI, no arbitrary images, recipe version recorded |
| Report format drift | Adapter fixtures pinned to each tool version; a new version is a recipe bump, not a silent parse |
| A run hangs | Deadline + abort kill the container by name; the slot is released; the state is `infra_failed` |
| The plan drifts from the matrix | `docs/quality/tool-matrix.md` is the authority; the audit reads it and the catalog, not prose |

## 7. Validation plan

- `pnpm verify` after each phase (the existing 13 steps).
- **Matrix audit:** a script over `docs/quality/tool-matrix.md` + `tool-catalog.ts` +
  `capability-register.md`; exits non-zero on a row without evidence or a level without a run.
- **Recorded runs:** one transcript per `execute` tool, stored under the evidence path the row
  names; the audit checks it exists.
- **Negative isolation:** no network in `none`; no cross-workspace read; non-root; read-only root;
  a killed job leaves no container.
- **Offline:** after pull, a run with no outbound; a missing image fails with the pull command.
- **Clean install:** Windows and Linux transcripts, install → doctor → pull → run → verdict.
- **UX:** axe, no-scroll, one primary, `test:render`; the persona e2e matrix.
- **Trust:** `pnpm capability:evidence --strict`, `pnpm findings:check`, scorecard `--strict`.

## 8. Non-goals (this plan)

- Hosted SaaS, accounts, multi-tenancy, billing.
- A mobile device farm (Appium/Maestro/Detox stay `deferred`).
- Executing hosted visual/test-management services (Percy, Applitools, TestRail, Xray); they stay
  `ingest`.
- Arbitrary user images or shell strings; only catalog recipes.
- AI auto-fix or autonomous merges; the verdict stays evidence-backed.
- Cloud-hosted runners and Windows containers; Linux containers through Docker Desktop only.
- Replacing the existing ingest path (`lupin check`, CI reporter) with the runner.

## 9. Open decisions

None. The defaults above are adopted: solo local-first, `lupin run` as the hero workflow, all 46
supported at honest levels, container isolation with an explicit host escape, and the existing
matrix as the breadth authority. If implementation finds a matrix row that cannot be executed
locally, the row moves to `deferred` with a ledger row and a recorded reason — it is not claimed.

## 10. Implementation status (2026-12-12)

Landed and green in this tree:

- **Phase 0/1:** recipe v2 schema (`setup`, `cacheKey`, `workspace`, `limits`, `version`, `suite`);
  network and workspace modes enforced by the host/container backends; cache-keyed setup that
  writes only the cache mount; per-job workspace copy; recipe execution wired into the runner's
  job router; the result-adapter registry moved to `packages/reporter`.
- **Phase 2:** `POST /api/v1/runs/plan`, `GET /api/v1/tools`, `POST /api/v1/runs/:id/rerun-failed`;
  `lupin run` (preview, `--yes`, `--recipe`, `--exclude`, `--json`, `--timeout`, exit codes),
  `lupin tools` and `lupin doctor`; authz matrix and OpenAPI regenerated.
- **Phase 4:** `planRun` maps detected tools to recipes with named gaps and exclusions.
- **Phase 7 (partial):** `scripts/tool-matrix-audit.mjs` reads the matrix and checks levels,
  recipes, evidence paths and declared counts; advisory by default, `--strict` for release.
  `pnpm verify:local` is green.

Passed on 2026-12-12 against a live Docker 29.9.2 daemon on the maintainer's host (the daemon was
started after the earlier blocked report), using the recipe executor and `lupin-egress`. **These
runs are not committed evidence:** neither `docs/quality/recipe-recordings/` nor
`tests/fixtures/qa-os/` is in this tree, so the table below is a local observation until plan
T0.2 and W1c land, not something a checkout can reproduce:

| Recipe | Result (local) | Report | Image |
| --- | --- | --- | --- |
| `alpine-smoke` | passed | exit code only | alpine 3.22 |
| `k6-load` | passed | `k6.json` (731 bytes) | grafana/k6 2.4.0 |
| `playwright` | passed | `playwright.json` (2478 bytes) | mcr playwright 1.55.0 |
| `vitest` | passed | `vitest.json` | mcr playwright 1.55.0 |
| `jest` | passed | `jest.json` | mcr playwright 1.55.0 |
| `mocha` | passed | `mocha.xml` | mcr playwright 1.55.0 |
| `lighthouse` | passed | `lighthouse.json` | mcr playwright 1.55.0 |
| `newman` | passed | `newman.json` | mcr playwright 1.55.0 |
| `pytest` | passed | `pytest.json` | python 3.13-slim |
| `go-test` | passed | `go-test.json` | golang 1.25 |
| `cypress` | passed | `junit.xml` (461 bytes) | cypress/included 14.5.4 |
| `zap-baseline` | passed (warnings only) | `zap.xml` (21,929 bytes) | zaproxy 2.17.0 |
| `playwright-snapshots` | passed | `playwright-snapshots.json` | mcr playwright 1.55.0 |

`vitest`, `jest`, `mocha`, `lighthouse`, `newman`, `pytest`, `go-test` and
`playwright-snapshots` were added to the catalog after their recordings; `playwright`'s argv was
replaced with the command that actually ran (the previous `npx playwright` form could not resolve
the package under the hardened profile). The browser image is shared by the JavaScript recipes
through `PLAYWRIGHT_IMAGE`.

Two hardened-profile defects were found and fixed while recording:

- **Cypress** needs its binary cache writable and more than 256 pids. The recipe now mounts a
  pulled cache at `/root/.cache/Cypress` and declares `limits: { pids: 4096 }`; the container
  backend also provides `--shm-size 512m` and a 256m `/tmp` for browser runtimes.
- **ZAP** derives `user.home` from a passwd entry the unknown uid lacks. The recipe sets
  `_JAVA_OPTIONS=-Duser.home=/work/.zap-home`, keeps its report relative to `/zap/wrk`, and runs
  the baseline script with `-I` so warnings do not fail the scan.

Still open:

- **Phase 3 breadth:** 23 `execute` matrix rows still have no recipe. The audit
  (`node scripts/tool-matrix-audit.mjs`) prints every gap; no level is raised without a recording.
- **Phase 6:** `lupin tools pull`, offline runs and clean-host install transcripts are not
  implemented; a clean Windows/Linux host is not available here.
- **Phase 5 and the rest of Phase 7:** the Tools grid already lists the 46 catalog tools; the
  level/last-run/pull columns and the release scorecard need the remaining recordings.
