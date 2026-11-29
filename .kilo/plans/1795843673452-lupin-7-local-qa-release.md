# Lupin 7.0.0 — a local QA release that answers one question

Written 2026-11-28 from the working tree. Paths in backticks
exist today; paths in plain text are created by the task that names them, so
`scripts/lib/docs-paths.test.mjs` keeps checking only real files.

**For the owner (Hebrew, one paragraph).** המוצר כבר עושה רוב מה שביקשת: התקנה מקומית, פסק דין
שחרור עם מגמת עליה/ירידה, מרכז Health, Toolbox שממליץ על כלים בחינם/בתשלום, ו-Launch שמריץ פקודות
שהריפו מצהיר עליהן. התוכנית הזו סוגרת את ארבעת הפערים האמיתיים — פרופיל מקומי נאכף, "הרץ הכול"
עם תשובה אחת, ייצוא דוח Quality & Health, וזהות חזותית חדשה — ואז מריצה את כל סוגי הבדיקות
ומוציאה 7.0.0. לא מוחקים קוד רשת; מכבים אותו בפרופיל המקומי ומסתירים אותו מהניווט.

## The owner's ask, as decisions

1. **Local only, enforced.** The app must run with no account, no cloud and no outbound call.
   Network capabilities stay in the tree (the gates and the capability register depend on them)
   but are refused or disabled under `LUPIN_PROFILE=solo`, which becomes the default.
2. **Run everything, one answer.** One action on Launch runs every suite the repository declares
   and returns one verdict with a per-suite breakdown.
3. **Export.** One Quality & Health report per project and for the whole install: HTML (exists,
   extended), JSON, CSV; PDF through the browser's print, never a server-side renderer.
4. **New visual identity.** "Instrument": graphite dark plane, warm-paper light plane, one sharp
   amber/lime accent, sharper geometry, larger type, more white. Same gates, new deliberately
   changed values — not a new component library.
5. **English interface, full RTL for content.** No translation layer.
6. **Local navigation.** GitHub, Delivery and Agents leave the sidebar; Toolbox moves from
   Settings to Tests and is called **Tools**.
7. **Version 7.0.0**, matching the existing `## Unreleased - Lupin 7` changelog section.
8. **Docker for the app, host runner for the tests.** The app keeps the published GHCR images and
   `start update`; the runner that executes the repository's tests runs as a host process, because
   the container has neither the repository nor its toolchain.

## What already exists — do not rebuild it

| Ask | Where it already lives | Gap this plan closes |
| --- | --- | --- |
| Release verdict, better/worse, why | `apps/web/src/components/Cockpit.tsx`, `packages/reporting/src/quality-pulse.ts`, `/dashboard/now` | nothing structural |
| Central quality + health | `apps/web/src/components/Dashboard.tsx` (`/dashboard`), `apps/api/src/services/repo-health-service.ts` | compose it into the report |
| Tool recommendations, free/paid | `apps/web/src/routes/dashboard/toolbox-page.tsx`, `packages/projects` scan | move out of Settings, call it Tools |
| Run a declared command | `apps/web/src/routes/dashboard/runner-page.tsx`, `apps/api/src/routes/projects.ts` (`run.start`) | no "run all", no aggregate verdict |
| Local profile | `apps/api/src/startup-policy.ts` (`solo` refuses LAN/tunnel) | integrations are still reachable in `solo` |
| Report download | `packages/reporting/src/cockpit-html.ts`, `apps/api/src/routes/cockpit.ts` | JSON/CSV, health sections, install-wide |
| Install / update | `scripts/lib/release-compose.mjs` (GHCR images), `infra/release/start.sh` (`update`, `compose pull`) | host runner, repo mount for scanning |

## Rules every task keeps

The rules of `.kilo/plans/1795712849115-lupin-7-ten-out-of-ten-plan.md` carry over unchanged:
tests written first and watched failing; missing evidence is never a pass; every table
workspace-scoped with a `docs/quality/tenancy-scope.json` row and an isolation test; every route
guarded with a `docs/quality/authz-matrix.json` row; every write audited; a regenerated
`docs/openapi.json` when the API changes; a capability-register row, a CHANGELOG line and a guide
page per feature; the design-system rules in `AGENTS.md`; no floor lowered. Every new defect first
becomes a row in `docs/quality/findings-ledger.json` with `provenance: "hand"`.

---

## Wave 0 — Baseline, and one green starting point

Record the starting reading before changing anything. Nothing in this wave ships a feature.

1. Run and save the outputs: `pnpm verify:local`, `pnpm test:integration`, `pnpm scorecard`,
   `pnpm findings:check`, `pnpm docs:check`, `pnpm bundle:budget`, `pnpm test:render`.
2. Run the database-backed suites against a throwaway PostgreSQL 16 on loopback (the pattern in
   `pg-local.tmp.ps1`: `postgres:16-alpine` on port 55432, database `automate`), set
   `DATABASE_URL`, then `pnpm test:e2e`, `pnpm test:e2e:profiles`, and
   `pnpm exec playwright test --project=layout-fit`.
3. Anything red becomes a ledger row before it is fixed. Record `not_configured` for k6, ZAP,
   semgrep and gitleaks rather than reporting them as pass.

**Acceptance:** every red is either a ledger row or a known `blockedExternal` criterion; no
coverage, mutation, complexity, rendering or bundle ceiling is lowered.

---

## Wave 1 — Local only, enforced

### 1.1 One local-mode authority

- `packages/config`: derive `localOnly` from `LUPIN_PROFILE=solo` (the default). One flag, one
  reading, exported so the API and the web cannot disagree.
- `apps/api/src/startup-policy.ts`: under `localOnly`, refuse to boot when any outbound
  integration is configured, naming the variable: `LUPIN_REMOTE` (already refused),
  `LUPIN_LAN_MODE` (already refused), a GitHub App id/key, any connector credential, an OIDC
  issuer, and a remote runner registration secret. A configured integration is never silently
  ignored — that is ledger D3's defect.
- `GET /api/v1/features` gains `localOnly: true` and reports the integration domains as
  `disabled`, not `not_configured`.
- A composition test boots the API in local-only with a global `fetch` spy and asserts that
  serving the main routes makes no outbound request, and that no connector, GitHub or
  notification client is constructed.

**Acceptance:** a startup-policy test per refused variable; the fetch-spy composition test; the
`/api/v1/features` contract test.

### 1.2 Navigation tells the truth in local mode

- `apps/web/src/route-manifest.ts`: add `localHidden?: boolean` to a manifest entry, and filter
  `navTree`/`visibleTabsOf` by the local-mode flag from `/api/v1/features`.
- Hide from the sidebar in local mode: `prs`, `issues`, `repos`, `delivery`, `agents`. They keep
  their paths and render a single `LocalOnlyNotice` that names the setting which would enable
  them, so an old bookmark explains itself.
- Move `toolbox` from `section: 'settings'` to `section: 'tests'`, tab **Tools**. The path stays
  `/dashboard/toolbox`.
- In local mode, Settings hides `members` and `settings-identity`; Access, Sessions, Reports,
  Quality gates, Projects, Appearance and Deployment stay.
- `route-manifest.test.ts` gains the local-mode matrix: every hidden route still resolves, every
  non-hidden route still appears, and `/dashboard/toolbox` is in the Tests section.

**Acceptance:** the manifest test matrix, a `SideNav` test in local and non-local mode, and the
existing path-pinning test unchanged.

### 1.3 A host runner the install can start

The app stays in Docker and keeps `compose pull` / `start update`. The runner that executes the
repository's tests becomes a host process, because it needs the repository and its toolchain.

- `scripts/lib/release-bundle.mjs`: include a self-contained `runner/` folder in the release zip,
  produced by `pnpm --filter "@lupin/runner" --prod deploy --legacy`, so a bundle user has the
  runner without Lupin's source. Update `BUNDLE_FILES` and `release-bundle.test.mjs`.
- `infra/release/start.sh` and `infra/release/start.ps1` (and `start.cmd`'s pass-through): add

  ```
  start --with-runner <PATH>
  ```

  It does four things, each printed before it happens:
  1. refuses `<PATH>` that is not a directory, and refuses `--with-runner` without Node 24 and
     `pnpm` on the host, naming what to install;
  2. writes a generated `compose.local.yml` next to `compose.yml` — never edits the derived
     file, which `update` overwrites — holding a read-only bind mount of `<PATH>` at `/repo` on
     the **api** service (scanning reads, never writes), and runs compose with both files;
  3. starts the host runner with `RUNNER_API_URL=http://127.0.0.1:8080`,
     `RUNNER_REPO_MAP=/repo=<PATH>` and the existing `RUNNER_REGISTRATION_SECRET` from `.env`;
  4. records a pid file and stops that process in `stop`.
- The runner registers through the durable `/api/v1/runners/register`, `/heartbeat` and
  `/jobs/claim` routes (`apps/api/src/routes/execution.ts`), which stay enabled in production.
  It must not be pointed at the legacy `/runner/v1` control route, which answers 503 in
  production by design (capability row `runner.control-plane`).
- `scripts/lib/release-compose.mjs`: one new optional setting, `LUPIN_REPO_PATH`, documented the
  way the other `RELEASE_SETTINGS` are.
- The runner resolves `RUNNER_REPO_MAP` once, at startup, and refuses a job whose `repository`
  is a mapped path with no host equivalent. One mapping function, tested with a path that
  contains a space and a Windows drive letter.
- `start doctor` gains three lines when `--with-runner` was used: Node, pnpm, and whether the
  runner's heartbeat is fresh.

**Acceptance:** `scripts/lib/start-scripts.test.mjs` asserts the mount, the env, the refusal
messages and the pid lifecycle; a runner unit test covers the path mapping; `start doctor`
covers the three new checks; the guide site/guide/local-runner.md is new.

### 1.4 Setup registers the local repository

- `/dashboard/setup` detects `LUPIN_REPO_PATH` and offers **Use this repository** as the first
  option, registering `/repo` as the project path. With no path configured it keeps today's
  flow.
- The setup's last step is **Run everything** (Wave 2), so first run ends in a result rather than
  an empty dashboard.

**Acceptance:** a setup test for both branches; an e2e that registers the fixture repository and
sees a scan.

---

## Wave 2 — Run everything, one verdict

### 2.1 Contract and the pure verdict

- packages/shared-contracts/src/schemas/campaign.ts:
  - `CampaignPresetSchema = 'tests' | 'everything'`.
  - `StartCampaignBodySchema = { preset, commandIds? }`; `commandIds` is an ordered override and
    is validated against the scan, never trusted as an argv.
  - `CampaignSchema` with `id`, `projectId`, `preset`, `planned[]`, `children[]`, `verdict`,
    `reason`, `startedAt`, `finishedAt`, `window`, `dataAge`.
- The preset order is one published constant in shared-contracts. Tests: `unit`, `integration`,
  `contract`, `e2e`, `api`, `visual`, `mutation`, `mobile`; `everything` adds `coverage`,
  `static-analysis`, `types`, `formatting`, `build`, `database`, `security`, `performance`,
  `accessibility`.
- packages/reporting/src/campaign.ts: pure `aggregateCampaign(planned, children)`.
  - CAMPAIGN-1: if any child failed, the verdict is `failed`.
  - CAMPAIGN-2: if any planned child has no run or no verdict, the verdict is `unknown`.
  - CAMPAIGN-3: `passed` only when every planned child passed; an empty plan is refused.
  - `running` while children are active and none has failed.
  Register all three in `docs/quality/property-invariants.json`.

### 2.2 Persistence

- packages/db/src/schema/campaigns.ts: `run_campaigns` (`id`, `workspace_id` NOT NULL with a
  `restrict` key onto `workspaces`, `project_id` cascade, `preset`, `command_ids` jsonb,
  `created_at`, `created_by`) and `runs.campaign_id` (nullable, `set null`, indexed leading with
  `workspace_id`).
- Migration 0067_run_campaigns.sql through `pnpm db:generate`, with the journal and snapshot;
  `pnpm db:check` must pass.
- One row in `docs/quality/tenancy-scope.json`; a cross-workspace isolation test.
- The verdict is **derived on read**, never stored: one authority for a run's status.

### 2.3 API

- apps/api/src/routes/campaigns.ts:
  - `POST /api/v1/projects/:id/campaigns` (operator, honours `Idempotency-Key`): scans, orders,
    refuses an empty plan with a message naming why, writes the campaign and its children in one
    transaction, then starts the children through the existing `startRun`. If a child cannot be
    started, the campaign is left `unknown` with the reason; it is never reported as passed.
  - `GET /api/v1/projects/:id/campaigns/:campaignId` (viewer): the campaign with its children.
  - `GET /api/v1/projects/:id/campaigns?limit=` (viewer): newest first, cursor page.
- `pnpm authz:matrix` row per route; `pnpm openapi:generate`.
- SSE: a campaign view is derived from the run events already streamed, so per-suite status is
  live with no second feed. Live **logs** stay ledger MNT-207 and are not in this wave.

### 2.4 Web

- `apps/web/src/routes/dashboard/runner-page.tsx`: a primary **Run everything** with a preset
  select (Tests / Everything). The confirm dialog lists the ordered suites, each with its argv as
  tokens, and the working directory. Nothing on the page can carry a command line.
- New page `/dashboard/runs/campaign/:campaignId` (route manifest entry, detail page): the one
  verdict at the top, the per-suite table with live status, the failed suites first, one
  **Retry failed** action, and a link from each child to its run.
- Home: a **Run everything** call to action when there is no run in the window, and a campaign
  result under "what needs you" when one failed.
- Tests: the pure verdict table, the API route suite, the page tests, one e2e.

**Acceptance:** a campaign with one failing suite reads `failed` in the API, the page and Home; a
campaign with a suite the runner refused reads `unknown`, never `passed`.

---

## Wave 3 — The Quality & Health report

### 3.1 One model, built from the owners of the numbers

- packages/reporting/src/quality-report.ts: pure `buildQualityReport(input)` assembling
  - the release verdict and its data age (from `buildCockpit`),
  - the pulse and its one cause (`qualityPulse`),
  - the health dimensions and grade (the same reader `repo-health-service` uses),
  - test health: pass rate, distinct failing, flaky share, hollow and gap counts,
  - the newest campaign and its per-suite verdicts,
  - open findings by band and the capability register's `mock` rows,
  - supply chain and the scan's maturity,
  - `sources[]`: every figure names its endpoint, window, unit and observation time.

  No new score and no new formula; a missing input is `not measured`, never `0`.

### 3.2 Three renderings

- packages/reporting/src/report-html.ts: a self-contained page that fetches nothing, with the
  same `<meta>` policy and the same escaping as `cockpit-html.ts`. Extend the existing token
  constants; do not copy a second palette.
- packages/reporting/src/report-csv.ts: long format —
  `section,metric,value,unit,window,source,observed_at` — RFC 4180 quoting, and a leading `'` on
  any cell beginning `=`, `+`, `-` or `@` so a spreadsheet cannot execute a test name.
- packages/reporting/src/report-json.ts: the model as published. One schema in
  shared-contracts, parsed on write so the two cannot drift.

### 3.3 Routes and the export UI

- apps/api/src/routes/report.ts:
  - `GET /api/v1/projects/:id/report.html|.json|.csv` (viewer),
  - `GET /api/v1/report.html|.json|.csv` (viewer) for the install.
  Each carries `content-security-policy`, `x-content-type-options: nosniff`,
  `referrer-policy: no-referrer`, `cache-control: no-store`, and `download=1` adds
  `content-disposition` naming the project and the day. Authz rows and OpenAPI regeneration.
- Web: an **Export** menu on Home and Health with **HTML**, **JSON**, **CSV** and **Open
  printable report**. The printable report is the HTML route in a new tab with a one-line note
  that the browser's Print dialog makes the PDF; no server-side renderer and no new dependency.

**Acceptance:** CSV injection tests for all four prefixes; HTML escaping of a test name carrying
markup; a byte-size ceiling on the HTML page; a test that the page issues no fetch; route access
per role; the export menu has one primary and no hand-written button colour.

---

## Wave 4 — The Instrument identity, and the states nobody drew

### 4.1 Tokens

- `packages/ui/src/tokens/theme.css` and `packages/ui/src/tokens/colors.ts`: new plane and accent.
  - Dark: graphite, four steps, hue about 250 and chroma under 0.01, rising in lightness.
  - Light: warm paper, hue about 95 and chroma under 0.005.
  - Accent: amber in dark, a deeper amber in light; used only for focus, active, link and the one
    solid primary fill.
  - Status hues stay at least 20 degrees apart; `info` stays visibly not the accent.
  - Geometry: 8px controls, 12px panels, 1px hairlines; one shadow, overlays only.
  - Type: keep the three committed binaries; raise the display and title steps and the body
    line-height in `theme.css`.
  - Motion: new durations and easings **inside** the calm limits (arrival ≤150 ms and 4px, exit
    `--lupin-ease-in`); `animate-reveal` stays unused unless a screen earns it.
- `site/guide/design-language.md`: every changed value with its measured number.
- Gates updated deliberately in the same commit, never weakened: `packages/ui/src/tokens/theme.test.ts`
  (chroma floors and hue bands re-measured), `packages/ui/src/tokens/palettes.test.ts`, `packages/ui/src/tokens/motion.test.ts`,
  `apps/web/src/motion-rubric.test.ts`, `apps/web/src/theme-resolution.test.ts` (no literal
  colour, every class resolves), `pnpm site:doctor` check 8.
- The `surface-translucent` utility keeps its eight files; no new `backdrop-*` anywhere.

### 4.2 The frame and the core journeys

- New app frame in `apps/web/src/components/SideNav.tsx` and `apps/web/src/components/kit.tsx`: a place header,
  one command bar, a page frame that fits the viewport from `lg`, and a hero whose mark, word,
  reason, numbers and one action are the same five parts everywhere.
- The five journeys get the pass, in this order: Home (verdict → pulse → what needs you → Run
  everything), Health Overview, Launch and a campaign, Tests → Tools, and Run detail.
- Row to detail: a shared-element transition within the calm limits, and `j`/`k` on every page
  list under `[data-page]`. Reduced motion removes the transition entirely.
- RTL content: a pass over `apps/web/src/components/Bidi.tsx` users — repository names, branch names, file
  paths, quoted test output — with the logical-utility gate green.
- Loading, empty, error and partial states come from `LoadingState`, `ErrorState` and
  `EmptyState`; no page draws its own.

### 4.3 The state matrix UI-1 (b) asks for

- docs/quality/state-matrix.json: one row per route in `route-manifest.ts` with the four states,
  the test that proves each, and an explicit exception where a state cannot occur. A node:test in
  `scripts/lib/` fails when the matrix and the manifest disagree in either direction.
- A table-driven web test renders every visible route in each state by stubbing the page's own
  client module, so a route with no empty state fails the suite.
- UI-1's resolution is updated; the row closes on both conditions.

### 4.4 Re-measure

- `pnpm test:e2e --project=layout-fit` and the accessibility project; `ui-audit-baseline.md`
  records the new reading.
- `pnpm test:render`; if a ceiling must move, `pnpm render:baseline` is run deliberately and the
  reading is labelled with the host it came from. Home is added to
  `tests/performance/rendering-budget.json`, which is PERF-2's removal condition.
- `pnpm bundle:budget`: a growth past 15% is either split out of the entry chunk or raised in one
  commit with the recorded reason. A raised budget is never a silent edit.

**Acceptance:** the no-scroll contract passes on every route at every measured size; axe reports
zero serious and zero critical in both themes; every visible route has four state rows; the
rendering budget and bundle budget pass or are deliberately re-recorded.

---

## Wave 5 — Release 7.0.0

1. Bump the root `package.json` to `7.0.0`; leave the private workspace packages alone.
2. `docs/CHANGELOG.md`: replace `## Unreleased - Lupin 7` with `## 7.0.0 — 2026-11-28` and add
   the four sections: local-only, run everything, the report, the identity. Every feature task
   above already added its line; this is the heading and the ordering.
3. Update in the same commit: `docs/migration/capability-register.md` (local mode, campaigns,
   report, all `real` with their evidence), `docs/quality/authz-matrix.json`,
   `docs/openapi.json`, `docs/quality/tenancy-scope.json`, `docs/quality/scorecard.json` if a
   criterion changed, `docs/quality/findings-status.json` after a deliberate `findings:baseline`.
4. Guides: site/guide/local-runner.md, site/guide/reports.md, and the run-everything section
   of `site/guide/five-minutes.md`; README's quick start names `start --with-runner`.
5. Run the full validation below. Do not tag while any step is red.
6. `pnpm release:bundle` and `pnpm release:notes --tag v7.0.0`; inspect the zip and the notes.
7. Commit on `release/7.0.0`. Creating the tag and pushing are separate, explicitly confirmed
   actions: the implementation agent asks before either.

### Validation runbook

```powershell
# Static + unit + integration + build, on a host without semgrep/gitleaks
pnpm verify:local

# Database-backed suites: a throwaway loopback PostgreSQL
docker run -d --name lupin-release-pg -e POSTGRES_USER=automate `
  -e POSTGRES_PASSWORD=local-only -e POSTGRES_DB=automate -p 55432:5432 postgres:16-alpine
$env:DATABASE_URL = 'postgresql://automate:local-only@127.0.0.1:55432/automate'
pnpm test:e2e
pnpm test:e2e:profiles
pnpm exec playwright test --project=layout-fit
pnpm test:render
pnpm bundle:budget
pnpm scorecard
pnpm docs:check

# The slow gates, after a build
pnpm build
pnpm mutation
pnpm mutation:ratchet
pnpm capability:evidence
pnpm deps:policy
pnpm license:check

# Release artifacts
pnpm release:bundle
pnpm release:notes --tag v7.0.0
```

k6, ZAP, semgrep and gitleaks are recorded `not_configured` on this host. They are never reported
as pass, and no ledger row that needs them is closed from here.

---

## Risks and the answer to each

| Risk | Answer |
| --- | --- |
| The identity change trips dozens of pinned design tests | Update the tests in the same commit with re-measured values; never delete an assertion, never lower a contrast floor |
| A campaign hides a suite that never ran | CAMPAIGN-2 and CAMPAIGN-3: a missing child is `unknown`, and the page says which suite has no run |
| The host runner cannot see the repo the API scanned | One mapping, `/repo` → host path, resolved once and refused when absent; tested with a space and a drive letter |
| The `solo` refusal bricks an existing upgrade | The refusal names the exact variable to unset, and the guide documents the migration |
| The report becomes a second source of numbers | It is built from `buildCockpit`, `qualityPulse` and the health reader; the JSON schema is parsed on write |
| Bundle growth from the new CSS | Split the entry chunk or raise the budget in one recorded commit |
| PERF-2 needs a reference host | Record the reading on this host, labelled as such; the ledger row closes only on a reference run |

## Out of scope

Hebrew or any translated interface; deleting the network code; server-side PDF; new font binaries
and their licences; Kubernetes and high availability; the k6 and ZAP producers (BK-2); Jira both
ways; MCP write tools; live log streaming (MNT-207 stays debt with its removal condition).
