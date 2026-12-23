# Changelog

> Historical release claims are not current product truth. Current capability status is `docs/migration/capability-register.md`.

## 7.0.0 - 2026-12-23 - Handoff release: marketplace, Kubernetes/HA, mobile matrix and AI governance

### Added

- **Per-workspace model profiles.** `model_config` now holds several named profiles with a
  provider, model, http(s) endpoint, optional sampling bounds and system prompt. A new profile is
  `pending`; an admin approves or rejects it with a note, only an approved profile can be
  activated, and a partial unique index enforces one active profile per workspace. Editing an
  approved profile returns it to pending and deactivates it. The live AI gateway and
  Settings → AI provider share `activeModelProfile()` as the reader, and the active profile's
  provider, endpoint, model, temperature, max tokens and system prompt win over installation
  settings. Every create, update, approval, rejection, activation and deletion is audited;
  another workspace's profile is 404 (migration 0078, capability `ai.model-profiles`).
- **Cloud and local model providers.** The gateway now resolves OpenAI-compatible, Anthropic
  Messages and Google Gemini adapters beside Kilo, Ollama and keyless vLLM through their environment
  pairs, and a profile maps to exactly its provider endpoint with the installation key while the
  adapters stream text, usage and finish reasons. Anthropic and Gemini profiles are selectable in
  Settings → AI provider (migration 0079). Cross-provider fallback, per-profile zero-data-retention flags and prompt redaction are
  covered under AI provider governance below.
- **Offline signed catalog verification.** `lupin recipe verify` verifies a signed plugin and
  recipe catalog offline and refuses a tampered catalog, an unknown permission or a recipe naming
  a plugin the catalog does not carry; `lupin recipe add <id>` verifies and installs the recipe,
  its plugin permissions and the catalog digest into `.lupin/recipes.json` (capability
  `platform.marketplace`).
- **Language and direction in the interface.** Settings → Appearance now offers the twenty shipped
  locales; the choice persists per browser, sets `lang` and `dir` on `<html>` (right-to-left for
  Arabic, Hebrew, Persian and Urdu), translates the sidebar place names, and uses the chosen locale
  for dates and numbers. Unknown or region-qualified stored tags are normalised. Page copy outside
  navigation is still English (capability `platform.i18n`).
- **Opt-in Kubernetes/HA Helm chart.** `infra/helm/lupin` deploys the API, worker and web
  as multi-replica Deployments with readiness/liveness probes, rolling updates with
  `maxUnavailable: 0`, zone and host spread, resource limits, non-root read-only containers
  and no service-account token; CPU HPAs and disruption budgets for API and worker (plus a
  web PDB); a pre-install/pre-upgrade migration Job; a backup CronJob that dumps with
  `pg_dump -Fc` to a PVC and prunes by retention; and one existing Secret referenced by
  `secretKeyRef` for every credential. Every image requires a `sha256` digest and the chart
  refuses to render without one (the gate proves the refusal); a PDB renders only when the
  Deployment has more replicas than `minAvailable`, so a one-replica install can still drain.
  `values.schema.json` is closed (`additionalProperties: false`) and refuses unknown values,
  including an `apiService.name` override the web nginx could not follow. `pnpm helm:verify`
  lints the chart and checks the pinned, 5-minute-schedule, minimal and single-replica renders
  in CI (`deploy.kubernetes-ha`, ADR-019 accepted). The runner, PostgreSQL and
  the object store stay outside the chart; `docs/operations/ha.md` documents install,
  autoscaling, restore and the multi-region procedure, and states that a live cluster and
  multi-region drill are not yet recorded.
- **Mobile device matrix and device-cloud contracts.** The device matrix (version 1,
  Appium/Maestro/Detox, app, devices naming BrowserStack, Sauce Labs, LambdaTest or Kobiton,
  shards) is a shared contract validated offline by `lupin mobile verify --matrix <file>`
  and by `POST /api/v1/mobile/matrix/validate` (viewer); `GET /api/v1/mobile/providers`
  (viewer) lists the four Appium hubs and vendor-options namespaces, and the API previews W3C
  `alwaysMatch` capabilities for Appium devices (Maestro and Detox report `vendor-api`).
  The `appium`, `maestro` and `detox` recipes are catalogued as `deferred` (Appium without
  relaxed security; Detox's JUnit JSON path matches its command); `app.url` must be `https`
  without credentials. No live provider session is recorded and the mobile agent still answers
  `501` (`platform.mobile-devices` real; `quality.mobile` deferred). The guide states that the
  push subscription helper is not yet wired into a served app.
- **OCI layout distribution and the marketplace screen.** `lupin recipe export --out <dir>`
  writes the verified signed catalog as an OCI Image Layout 1.0.0 artifact (a manifest, an empty
  config and one canonical-JSON catalog bundle layer, every blob content-addressed), and
  `lupin recipe verify|add --layout <dir>` verifies and installs from that layout, refusing a
  tampered blob, a re-digested catalog whose signature fails, or a mismatched descriptor size.
  `GET /api/v1/marketplace/catalog` (viewer) and Settings â†’ Marketplace show the verified
  plugins, their permission badges, the catalog digest and each recipe's install command; the
  screen only reads, and installation stays in the CLI (capability `platform.marketplace`).
  `lupin recipe verify|add` default to that shipped catalog when the working directory has no
  catalog files, so the screen's install command works in a fresh project; `--layout` is
  verified against an external trust anchor (`--public-key`, or the shipped key by default)
  and a self-consistent layout signed by another keypair is refused. `lupin recipe verify`
  computes the catalog digest over the canonical raw catalog, matching the SDK and the API.
- **TCO calculator.** `computeTco()` compares self-hosted and managed monthly cost from the
  operator's own execution, runner, storage, seat and AI-token prices; it returns per-line USD,
  monthly/annual difference and the cheaper option, rejects negative/non-finite inputs and ships
  with arithmetic and crossover tests (capability `platform.tco`).
- **Azure Test Plans round-trip.** The TMS importer/exporter now covers a fifth incumbent alongside
  TestRail, Xray, QTest and Zephyr, reading Azure work-item fields and Test Steps XML and writing
  the same supported subset back (fixture and tests included; capability `quality.desk`).
- **SDK conformance gate.** `pnpm sdk:conformance` reads the four SDK descriptors and runs the
  TypeScript, Python, Go and Java conformance suites against the same contract; the
  `sdk-conformance` CI job installs the toolchains and fails on a missing one (capability
  `platform.sdk`).
- **AI provider governance.** A model profile carries a zero-data-retention flag (migration 0080);
  an active profile that fails before its first streamed chunk falls back once to the installation
  provider and records/audits `ai.provider-fallback`, while a ZDR profile never falls back.
  Outbound prompts and the profile system prompt are redacted through `redactSecrets` before any
  provider receives them. The settings panel exposes the ZDR flag.
- **The worker's mutation score is measured and ratcheted.** A clean-checkout run recorded 76.96
  (1,385 valid mutants: 1,033 killed, 33 timeout, 287 survived, 32 with no coverage) in
  `docs/quality/mutation-baseline.json`; `apps/worker` joined the nightly mutation job and the
  separate `mutation-worker` job was removed. The API's 37,241-mutant run remains ledger `MNT-205`
  (`blockedExternal`) until the journal-path fix and split-by-directory lane exist.
- **The complexity ceiling is 10.** No new function may be more complex than 10. The 124 existing
  functions at 11 or 12 are recorded in `docs/quality/complexity-baseline.json` and are worked down
  from there; none may get worse and no file may gain one.

- **Choose the AI model.** Settings → AI provider has a Model field that suggests the models the
  provider lists; narration, briefings and test proposals all use the one chosen, instead of
  whichever the provider happened to list first. `LUPIN_AI_MODEL` sets it from the environment.
- **A five-minute demo.** `pnpm demo` registers a sample repository, sends three JUnit runs
  on one commit and prints the cockpit. Two runs pass and one fails, and one test toggles,
  so Home has a verdict and a flake to explain. It talks only to loopback, needs no account
  and reuses the project by slug.
- **One-command import.** `lupin results --file <path>` imports JUnit, Playwright JSON,
  CTRF, Jest, Vitest, Mocha and Allure, detects the format from the file, and posts it to
  the same tests door as `lupin test`. An unknown file is refused by name.
- **Failing tests on the pull request.** The GitHub check run annotates each unquarantined
  failing test at its file, beside the diff-guard and coverage annotations, and its details
  link opens the cockpit.
- **Failure classification.** The copilot reads each cause as flaky, regression, environment
  or unknown and says why. Flaky uses the previous run on the same branch; a history read
  that fails leaves the class unknown instead of failing the explanation.

## 6.0.0 - 2026-12-21 - GA: PostgreSQL 18, Node 26, real IdP and measured Home

### Added

- PostgreSQL 18 is the supported database everywhere: compose mounts the new
  `postgres18_data` volume at `/var/lib/postgresql` and every CI service uses
  `postgres:18-alpine` by digest; `start.sh` and `start.ps1` detect a running 16 container,
  dump it with `pg_dump -Fc`, restore into the new 18 volume and keep the old volume for
  rollback.
- Node 26.15.1 is the runtime across `engines.node`, `.nvmrc`, the six Node Dockerfiles and
  every workflow; images and `npx` callers use the `packageManager` pnpm version because
  Node 26 removed Corepack.
- OIDC and SCIM are proven against a real Keycloak 26.4.7 realm: sign-in maps
  `ana@example.com` (group `qa`) to `admin`, and the issued session performs one SCIM user
  write; the redacted redirect chain is recorded in
  `docs/quality/identity-provider-transcript.json` (ledger `IDP-1` fixed).
- Home (`/dashboard/now`) is measured in `tests/performance/rendering-budget.json` beside the
  other four primary routes, with its own glass-depth ceiling, recorded on the reference
  install (ledger `PERF-2` fixed).
- The ZAP baseline capability row is `real`, backed by the recorded recipe scan
  (`docs/quality/recipe-recordings/zap-baseline.json` and its report).
- A 24-hour soak against the released `5.1.0` image on the reference install completed with
  0 failed requests, 100% checks, p95 21.98 ms and p99 75.43 ms across 12,682,185 requests;
  the transcript is `docs/quality/soak-24h.json` (ledger `SCALE-1` fixed).
- The 10/10 scorecard is extended from six to twelve areas — `security`, `scale`,
  `intelligence`, `test-management`, `evidence` and `platform` — with the seed criteria of
  the Lupin 7.0 programme, four new probes (`script`, `workflow-runs`, `dir-contains`,
  `count-at-least`) and unit tests for each direction of every probe. Every new area started
  at 0.0 with its seed criteria failing; the scorecard stays `pr-reporting`.
- ADR-016 (multi-workspace and organisations), ADR-017 (AI authoring as proposals, never
  authority), ADR-018 (plugin and marketplace supply chain) and ADR-019 (hosted and HA as an
  opt-in profile) record the programme's deliberate reversals of plan E §10 and the guardrails
  that keep the evidence moat.
- Boot-time vault rotation now goes through `rotateAllVaultSecrets`, which visits every
  workspace and is covered by a test that rotates two workspaces and audits both; the guide no
  longer claims the installation workspace only (ledger `W7-23` fixed).
- Nightly verifies the hash-chained audit trail against its migrated database with
  `pnpm audit:verify`, and `audit:verify` moves from `never-in-ci` to `nightly`.
- The public API has a versioning and deprecation policy in `docs/operations/api-versioning.md`.
- Case versions carry a per-field `diff` against the version before them (including the soft
  delete), shown in the case detail; `PATCH` bodies for cases, dashboards and alert rules no
  longer apply creation defaults to omitted fields.
- The Quality & Health report exports as a self-contained PDF beside HTML, CSV and JSON, at
  `/api/v1/quality-report.pdf` and `/api/v1/projects/:id/report.pdf`.
- A traceability completeness gate (`pnpm traceability:check --file <matrix.json>`) exits
  non-zero on unproven requirements and runs in the nightly smoke job.
- The production web server sends a CSP with a `script-src` policy hashing the inline theme
  script (never `unsafe-inline`), and HSTS beside the other security headers; a test keeps the
  hash and the script in step.
- A WCAG 2.2 AA evidence report (`packages/reporting/src/accessibility-report.ts`) maps axe
  rules to success criteria, keeps unmapped rules visible, and exports as JSON and a
  script-free HTML page at `/api/v1/projects/:id/accessibility-report.{json,html}`.
- Proof bundles (`packages/reporting/src/proof.ts`) carry a canonical `sha256:` digest,
  expiry and revocation; `lupin proof verify` checks one offline, and quality reports export
  proofs at `/api/v1/quality-report.proof.json` and `/api/v1/projects/:id/report.proof.json`.
- Agent actions dispatched through `/api/v1/agents/:domain/:action` write an audit row for
  both accepted and refused outcomes, with the failure code and attempt count.
- A validated dashboard YAML gallery ships in `dashboards/templates/` with a documented
  subset reader (`parseDashboardTemplate`) pinned to `DashboardBodySchema`.
- The local-model path has a recorded contract transcript
  (`docs/quality/local-model-transcript.md`) and a test that keeps the outbound-setting
  derivation from listing `ai.ollamaBaseUrl` as egress.
- A seeded failure corpus (`docs/quality/diagnosis-corpus.json`) is scored by the
  deterministic diagnosis classifier against stated precision/recall targets in CI.
- Predictive impact selection is measured against recorded scenarios
  (`docs/quality/impact-precision.json`); missed failures are listed for review, and the
  corpus fails below its precision/recall targets.
- Test-management importers round-trip native TestRail, Xray, QTest and Zephyr fixtures
  through one normalised case model (`packages/reporting/src/tms-import.ts`), with the four
  fixtures under `tests/fixtures/tms/`.
- An exploratory-session end-to-end journey records a charter through the API and reads it
  on the Quality Desk (`tests/e2e/product/exploratory-session.spec.ts`).
- Outbound webhooks carry an event catalog and a `v1` HMAC-SHA256 signature over
  `timestamp.rawBody` with replay-refusing verification
  (`packages/shared-contracts/src/schemas/webhook-events.ts`,
  `apps/api/src/services/webhook-signing.ts`).
- A generated CLI parity matrix (`docs/quality/cli-parity.json`, `pnpm cli:parity`) lists
  every API route with the CLI command that calls it and the CI test that exercises it, and
  fails on a route with neither.
- MCP write tools are opt-in: with `LUPIN_MCP_WRITE` set, an operator or admin caller sees
  `triage_finding` beside the read-only tools, project-pinned and audited as
  `mcp.finding.triage` (`apps/api/src/mcp/write-tools.ts`); every other caller stays read-only.

## 6.0.0-rc.1 - 2026-12-18

**Pre-release, not 6.0 GA.** The trust wave below is merged and the strict local gates are
green, but four GA exits are still open and this tag does not claim them: `PERF-2`/`MNT-214`
(rendered ceilings on the reference install), `SCALE-1`–`SCALE-3` (24-hour soak, N-1 upgrade,
restore drill), `IDP-1` (one real identity-provider flow) and `RUNTIME-1` (Node 26 pins). The
one remaining `mock` capability is closed by 6.2. The assets attached to this pre-release are
built locally and are **not signed**; signing is the 6.0 GA pipeline's job.

### Added

- A built-in whole-tree test-hygiene scanner (`@lupin/projects`
  `scanTestHygiene`): focused and skipped tests, hard sleeps, page pauses,
  tautological assertions, empty catches and CI steps that cannot fail, plus four
  off-by-default heuristic rules. Findings land in the opt-in
  `test-effectiveness` health dimension as `lupin-test-hygiene`; a local
  checkout is scanned by `POST /health/scan`, a git-sourced project uploads the
  files to `POST /health/test-hygiene`, and `lupin test-hygiene` and the
  `lupin-health` action's new `test-hygiene` input send them from CI. An optional
  Mjölnir SARIF report is classified into the same dimension, with no dependency.
- A truncated built-in scan now ingests `complete: false`, so an unread file is
  never reported as a fixed finding; the same fix covers the agent-config scan
  (ledger MNT-212).
- Per-file coverage floors in `docs/quality/coverage-baseline.json` and
  `scripts/coverage-ratchet.mjs`: 46 critical files (the vault, the workspace-scoped
  repositories, the runner execution paths, the reporting verdicts and every reporter adapter)
  now ratchet individually, so a regression in one file fails even when the package aggregate
  is flat. A removed file floor or a lowered one fails the same gate.
- `pnpm capability:evidence --strict`: implies `--run` and fails a `real` row whose command
  reports `not_configured`, so a capability cannot be real while its gate did not run.
- A tenth `docs:check` assertion, `hand-counts`: persona, skill, review-category, profile, font
  and read-only-agent counts in prose must equal the directory or file behind them. It parses
  hyphenated numbers (`twenty-one`), ignores a count inside backticks because that is a quoted
  historical claim, and is held to the agents whose frontmatter actually carries `edit: deny`.
- `pnpm janitor` (`scripts/janitor.mjs`): report-only by default, with `--apply` the explicit
  consent. It names stale merged branches, `: gone` branches, old stashes, orphan worktree
  registrations and dead state directories; it never removes the current branch, `main`,
  `master`, a branch checked out in a worktree, or an unmerged branch.
- The persona model (`apps/web/src/lib/personas.ts`): six QA personas, each with the three
  questions they open Lupin with, the existing metrics that answer them, the attention rules
  that rank their work, the landing page and the evidence links. It adds no formula; every
  source and route in the table is one that already ships, and a table test holds it there.
- `PersonaDashboardSchema` (version 1) and `buildPersonaDashboard`: cockpit, readiness, pulse,
  flake cost, change risk, repository health and test effectiveness in one versioned object.
  An absent reading is `null` and named in `missing` with a reason, so a page never draws a
  missing number as zero. `FlakeCostSchema` now lives in the contract, and the reporting
  module's types are its inferred types.
- The hidden `/dashboard/for/:persona` route and the Home "Viewing as" selector: the choice is
  stored per browser and carried in the address, `/dashboard/now` stays the default, and an
  unknown persona redirects home. The older three-role persona module is folded into
  `lib/personas.ts`, so one table names a persona and the attention order.
- Repository quality and health is one page: `/dashboard/repo/:projectId` now carries every
  scorecard beside the grade, dimensions and findings. `/dashboard/repo/:projectId/overview`
  redirects there and `repo360Path` returns the canonical address; the GitHub repository
  detail keeps its own address because it shows open work, not a second quality reader.
- Every cockpit metric prints where its number came from, over which window, and when it was
  last read (`MetricProvenance`). A missing value still renders an em dash and the status
  sentence, never a zero.
- The attention list is classified once: Home renders exactly `runsNeedingYou`'s two lists,
  and persona ordering lives in `attention.ts`. The Runs page and the sidebar count therefore
  cannot disagree about what needs you.
- The persona route is in the route manifest, so the axe and no-scroll suites include it
  automatically, and `tests/e2e/personas.spec.ts` has one test per persona, driven by the web
  table. The six runs need the seeded database, so they are recorded, not claimed, here.
- The runner has an execution-backend seam: `host` runs in the runner's process tree and kills
  it at the deadline; `container` runs one digest-pinned image with a read-only root, no
  capabilities, no network, a non-root user and CPU/memory/PID limits. A backend the runner
  does not have is a `CONFIG_FAILED`, never a silent downgrade.
- Per-job container isolation is real (`runner.job-isolation`): `isolation.test.ts` ran three
  Docker containers and proved non-root, a read-only root, no network, two workspaces that
  could not read each other, and a deadline that stopped the container. The register row moved
  from `missing` to `real` on that recorded run.
- The tool recipe catalog: `ToolRecipeSchema` declares a tool's backend, digest-pinned image,
  argv, environment allowlist, mounts, report format, timeout, network policy, support level and
  evidence; a starter catalog covers k6, ZAP and Alpine on the digests this repository already
  uses. A tag is refused outside solo mode, and a row is added without an executor branch.
- The generic recipe executor: `executeRecipe` reads a catalog row, runs it on the selected
  backend, writes the logs and `result.json`, and returns the report as an artifact for the
  existing upload adapters. A declared report that does not arrive is `infra_failed`; an
  exit-code tool is passed or failed with no invented tests.
- A `501` for an unconfigured browser, API, load or security pair now names the recipe it would
  need and the recipes the install carries; `mobile` keeps the SDK's body exactly because its
  recipe is deferred.
- Wave 3 is closed in code: rerun, cancel, log redaction and capability/label/slot leasing with
  fencing are verified by the existing runner and worker suites. Live log streaming stays the
  open `MNT-207` debt rather than a claimed feature.
- Wave 6 is closed: `pnpm verify:changed` gives a package-scoped lint/typecheck/test signal
  without the full gate, and the gate inventory counts are current.
- The catalog carries the two browser recipes the matrix targets: Playwright
  (`mcr.microsoft.com/playwright` v1.55.0) and Cypress (`cypress/included` 14.5.4), both
  digest-pinned, reporting through the existing Playwright JSON and JUnit readers. No capability
  moved: `tool.playwright` stays `missing` until an execution is recorded.
- Wave 5.2: every alert names a section in `docs/operations/runbooks.md`, which defines the
  SLIs and targets, and `scripts/lib/alert-runbooks.test.mjs` fails on an alert with no
  runbook or a section that does not exist.
- The dependency review closed MNT-211: the baseline records the versions the lockfile resolves, every security override is re-dated after a clean `pnpm audit`, and `pnpm deps:policy` reports nothing.
- ADR-015 closes DEP-3 by its own alternative: the imperative composition root stays, Effect remains the bootstrap lifecycle boundary, and the trigger for revisiting is named.
- The source-level enum CHECK gate: `tests/integration/src/enum-source-constraints.test.ts`
  fails when a `text(..., { enum })` column has no `<table>_<column>_check` in the table's
  own `check(...)` list or in a committed migration, and `pnpm db:generate` runs it after
  the generator. The database assertion in `enum-constraints.test.ts` still runs in `pnpm test`.
- The encoding gate refuses the three marks a Windows-1252 round trip leaves behind
  (U+00E2 U+20AC, U+00C3, U+00C2) and a byte-order mark, beside the U+FFFD it already caught.
  `scripts/lib/encoding-integrity.mjs` reports all three with the line, column and a quoted
  window, and the tree scan repaired every occurrence it found — prose in the API, web and
  worker, and a stray BOM in fourteen source and fixture files. The two fixtures that are
  invalid UTF-8 on purpose keep their named exemption.
- Two nightly jobs measure mutation for `apps/api` and `apps/worker` (ledger MNT-205).
  `scripts/mutation.mjs` accepts an application by name, the default target stays the five
  packages, and the jobs are `continue-on-error` with no ratchet step until a score is
  recorded: an unmeasured package that joins `MUTATION_PACKAGES` would make every nightly red.
- The findings ledger records four reference checks that were only prose: `SCALE-1`
  (24-hour soak), `SCALE-2` (N-1 upgrade for 5.2 to 6.0), `SCALE-3` (backup and restore on a
  released image) and `IDP-1` (one real identity-provider flow). Each names an owner, the
  reference command or runbook procedure, and a removal condition; none is a pass.

### Changed

- The `vitepress>vite` override is `^6.4.6`, closing GHSA-p4f5-76q4-ffq7, a critical
  remote-code-execution advisory in the Vite dev server (`DEP-6`). `pnpm audit
--audit-level=high` is clean and the VitePress build runs on the resolved 6.4.6.
- Root `pnpm lint` is now `turbo run lint --concurrency=4` plus one bounded pass
  (`--max-old-space-size=2048`) over the non-package trees, and the three `tools/` packages
  have their own lint scripts. It exits 0 on a normal developer host instead of exhausting a
  6 GB heap (ledger MNT-209). No rule was disabled.
- `docs:dead-exports` is no longer a separate gate: its assertion is the sixth file in
  `pnpm docs:check`, and the `docs` workflow runs one step instead of two. The gate count fell
  by one and no check was weakened.
- `pnpm audit --audit-level=high` is clean again: five patch overrides (cross-spawn, css-what,
  glob, minimatch, ws) close one critical, four high and seven moderate advisories. Each
  override names its advisory and carries a 2027-01-10 review date.
- Wave 0 provenance is committed: `docs/quality/program-reconciliation.md`,
  `docs/quality/baseline-2026-12-10.md`, `docs/quality/source-of-truth-map.md` and
  `docs/quality/tool-matrix.md`; Wave 1.6 adds `docs/quality/gate-inventory.md`.
- The documentation site follows the app's design: a home built on the status band with real
  product shots in the reader's theme, a glass nav, Inter Display for the headline and metric
  values, sections that reveal on scroll (and not under reduced motion), a guide shell with a
  68ch measure and the active sidebar item in the accent, a new share card, and a theme that is
  right on the first paint. axe finds nothing on `/`, `/he/` and `/guide/first-verdict` in both
  themes, and `tests/e2e/site/home.spec.ts` measures LCP and CLS on the built home (ceilings of
  4 s and 0.1, so a gross regression fails; no second budget beside `rendering-budget.json`).
  The nav's outlined button no longer flashes solid before hydration, and dark code comments
  clear 4.5:1.
- The Docs deploy builds again: a colon in `not-covered.md` broke its front matter, and a
  `{{ }}` in `upgrading.md` was read by Vue as an interpolation. `pnpm demo` no longer fails on
  a commit that is not hexadecimal.
- Mutation for `packages/shared-contracts` is measured without static mutants (ledger
  `MNT-216`, extending `MNT-90`). A fresh run reported 961 module-level mutants as `Survived`
  with `testsCompleted: 0` — no test ran — while a hand-applied mutation fails the catalog's
  golden comparison, so the score was charging the suite for a runner defect. The floor in
  `docs/quality/mutation-baseline.json` is unchanged. New golden and boundary tests also close
  the real gaps the same run exposed in `tool-catalog.ts`, `settings.ts`, `branch-verdict.ts`,
  `legacy-reporter-adapter.ts`, `test-identity.ts` and `canonical-reporting.ts`.
- `pnpm mutation apps/worker` was measured for the first time (ledger `MNT-205`): 1,375 valid
  mutants, 1,027 killed, **77.24** with static mutants ignored, about 35 minutes on the
  development host. It is the floor the worker's nightly runs must not regress. The API has
  no nightly job yet: an attempt found 36,080 mutants and a dry run that fails on a
  runner-relative journal path, both recorded in `MNT-205`.
- `pnpm site:doctor` walks the tree once per process instead of five times: the file index,
  the site's documents and the capability register are each built once and shared by checks 4
  and 5. The link resolver also fixes a route target that was joined without its slash, so
  `/pages/example` now resolves to `site/pages/example.md` rather than `sitepages/example.md`.
- `pnpm janitor --apply` removed two merged branches, the merged and `: gone` sets, a 32-day
  stash and three orphan worktree registrations; the root `e2e.log`, `render1-3.log` and
  `pg-local.tmp.ps1` are deleted. `AGENTS.md` now states that `.omo`/`.sisyphus` were removed,
  and that this tree deliberately carries no Kilo project config file and no `.kilo/command/`.
- `docs/quality/program-reconciliation.md` carries the 6.0–6.4 slice IDs from
  `.kilo/plans/1797333974632-lupin-6-five-ga-releases.md`, so each open item maps to one task
  of the programme and plan D's gate letters stay the vocabulary.

### Fixed

- One unsupported schedule (a blackout window, an invalid timezone, or a catch-up over 100
  occurrences) no longer aborts the poll: the worker reports that schedule and continues, so
  the rest of the install's schedules still run (`SCHED-1`).
- A supply-chain card with no vulnerability scan and no licence policy is `insufficient` with
  no score rather than passing at 100 (`SUPPLY-1`): SLSA and SBOM freshness are process
  evidence, and the two security readings are now required for a pass. The test-effectiveness
  header now states what it computes: the mean of the measured proportions (`TESTEFF-1`).
- `validate` returns a copy of the session record, so a reader cannot extend or un-revoke a
  session (`AUTH-1`), and a token scoped to `runs` no longer writes unlisted areas such as
  projects and dashboards — an unlisted write needs `settings:write` (`SCOPE-1`).
- The Playwright runner hands the repository process an allowlisted environment instead of
  every host variable a name denylist did not recognise (`EXEC-1`); `DATABASE_DSN`,
  `GH_PAT` and `AWS_ACCESS_KEY_ID` no longer reach untrusted repository code. `GitCheckout`
  refuses a sibling directory that shares the checkout prefix (`EXEC-2`).
- Jira and GitHub base URLs refuse a link-local or metadata host, which is never a tenant
  and would have sent the bearer token to the cloud metadata service (`CONN-1`), including the
  IPv4-mapped IPv6 spelling (`CONN-3`); private and loopback hosts remain allowed for
  self-hosted deployments. A token scoped to `runs` cannot read or write the dashboard and
  alert-rule configuration (`SCOPE-2`). Slack and Telegram now carry the rate-limit delay a
  refusal names, so the SDK waits as told instead of retrying immediately (`CONN-2`).
- A chat turn whose assistant message failed to save is no longer reported as complete
  (`CHAT-1`). The route forwards one terminal `done` frame, written only when the append
  succeeded; the partial text and a `CHAT_PERSIST_FAILED` error frame still reach the client,
  and the new test fails if `done` appears after the error.
- The copilot conversation list counts messages with `count(*) … group by conversation_id`
  instead of reading every message row in the workspace (`PERF-3`), and the project portfolio
  reads its latest and trend snapshots in two `DISTINCT ON` statements instead of two per
  project (`PERF-4`, seven statements for three projects before, three now). Both are pinned
  by PGlite tests that count the statements Drizzle issues.
- A cold settings page reads `installation_settings` once, not once per setting (`PERF-5`):
  the cache is filled through one shared in-flight promise, and the test counts the selects
  (21 before, 1 after).
- A JUnit `<flakyError>` is recorded as `flaky` with `flakiness: observed` instead of as a
  clean pass (`JUNIT-1`), and both reporters encode the run-id segment of an artifact URI so
  an upload cannot restructure the reference with `/`, `?` or `#` (`REP-1`).
- A scheduled report whose send answers 5xx is no longer retried, because that answer may
  follow a message that arrived (`DELIVERY-1`); only codes in `NOTHING_WAS_SENT` retry. The
  delivery lease is renewed while a send is in flight, so a send slower than the lease cannot
  be claimed and sent twice (`DELIVERY-2`).
- The web client's `ApiError` now carries the server's stable `code` (`WEB-1`), a failed
  cookie logout rejects instead of claiming the session ended (`WEB-2`), and the preferences
  doc no longer describes a Focus mode that was removed (`WEB-3`).
- The project detector refuses a path or a committed link that resolves outside the checkout,
  and refuses to walk more than 100,000 entries or 32 levels or to read a file over 8 MiB
  (`PROJ-1`, `PROJ-2`). The agent-config scan already had these bounds; the shared view did
  not.
- The alert transition list is bounded (default 100, `limit` up to 500) and says when it is
  the most recent page rather than the whole history (`PERF-6`); the Alerts screen shows that
  notice, and `limit=0` is a 400.
- A re-delivered `test:begin` no longer resets a finished test and double-counts it in the
  run's counters (`REP-2`); the begin writes nothing when the stored test is not `running`,
  and a real retry is still counted through its `test:end`.
- `lupin upload` (and `deploy`, `agent-config`, `test-hygiene`) refuses a 200 whose body is
  not JSON instead of reporting a successful upload with zero findings (`CLI-1`), and upload
  refuses a `--file` that resolves outside the working directory through a link (`CLI-2`).
  It opens the report once and checks and reads that descriptor, closing a CodeQL
  file-system race (`CLI-3`).

## 5.2.0 - 2026-11-29 - the branch verdict

One answer to "can this branch merge?", built from evidence that already existed separately:
the repository gate, the tests a change needs and the flakiness of the head.

### Added

- **`health.branchVerdict`** in `lupin.config.json`, off unless enabled. A changed source
  file with no coverage entry is `unknown`, never covered; a failing test always fails the
  branch; flakiness reads the execution store's `QualityPolicy.maxFlakyRate` and nothing else.
  An invalid block is a `not_configured` verdict naming the field, not a crash.
- **`lupin verdict`**, which reads the change from `git diff`, posts the same changed files
  to every project whose checkout is this one, polls for at most the policy's wait, and exits
  1 on a failed or unknown answer. `--post` writes one check per project and one aggregate
  comment with the job's own `GITHUB_TOKEN`.
- **The composite action** `actions/verdict@v5.2.0`, which wraps the CLI.
- **`POST /api/v1/projects/:id/branch-verdict`**, **`GET /api/v1/projects/:id/branch-verdict`**
  and **`GET /api/v1/branch-verdict`**, and `/dashboard/branches/:branch?commit=` showing
  the verdict, each project's gate, test and impact numbers, and the impact table.
- Migration **`0068_branch_verdict_inputs`**: the changed-file snapshot per project, branch
  and commit, with a hard workspace boundary and 200 snapshots kept per project. **The verdict
  is not a column** — it is derived on read, so it cannot disagree with its evidence.

### Changed

- `selectTests` moved to `packages/projects` so the server and the CLI's impact selection are
  the same authority; the CLI keeps its dependency-free copy and a test holds the two equal.

### Known limits

- No per-test attribution: a test named after a changed file is listed, never claimed to cover
  its lines. A test that covers a file it is not named after is not found by the selection.
- The changed-file snapshot is the caller's; the server validates paths but does not re-read
  the checkout.
- A monorepo needs each project's check name in branch protection; there is no single global
  check.

## 5.1.0 - 2026-11-20 - your test reports, explained, with no server

### Added

- **`lupin check`**: reads JUnit XML or Playwright JSON on disk, with no server or token, and
  prints the verdict, the distinct failure causes (failures differing only in values are one
  cause), the flaky tests (retries, and tests that flip back and forth across runs) and the
  slowest tests. `--demo` runs it on three built-in CI runs; `--html`, `--markdown` and
  `--json` write the result for a pull request, a job summary or a script (REL-22).
- **The `lupin check` GitHub Action** (`Sergey-Bar/Lupin/actions/check@v5.1.0`): the result in
  the job summary and one pull-request comment, updated on every push. A job with no report fails.

### Changed

- A test that started failing in the newest run is a regression, not flaky: `lupin check` calls a
  test flaky only when it passed on a retry or changed back after changing.

## 5.0.0 - 2026-11-19 - QA at the pace of AI-era development

Every journey a QA engineer or SDET needs is proven end to end against PostgreSQL, and
`pnpm release:readiness` says so. `@lupin/cli` and `@lupin/playwright-reporter` move from 1.0.0
to 5.0.0, in step with the product. They are not on npm yet: both are attached to this release as
tarballs (`npx -p <release url>/lupin-cli-5.0.0.tgz lupin`). Upgrade notes: `site/guide/upgrade-5.md`.

### Fixed

- **Connecting a repository said it failed when it had worked (REL-1).** The registration
  response dropped each command's label, which the web client requires.
- **Home never saw a quality gate on a PostgreSQL install, and a green CI upload could not pass
  one (REL-2).** The readiness card and `GET /runs/:id/gate` now read one gate
  (`execution/run-gate.ts`), and a run from an uploaded report records the report as its evidence.
- **A token printed in a failing test's output was stored as it was (REL-3).** Failure messages
  are redacted where both reporter doors store them.
- **A fifty-thousand-test suite could not be recorded (REL-4).** Test reports may be 32 MiB (was
  5 MiB), and tests are written in batches: 50 000 tests ingest in 6.7 s.
- **Uploading a passing suite graded a repository F (REL-5).** A plain JUnit upload no longer
  counts as a measured Tests score of 0.
- **`lupin gate` passed a commit whose tests failed, or were never sent (REL-8, REL-12).** It now
  fails both; a scan-only job passes `--allow-no-tests`.
- **The gate read only the newest run on a commit (REL-13)**, so a later shard hid a failing one.
  Every run counts, and a re-run replaces the results it repeats. A run still streaming, an
  interrupted one, an all-skipped one, and one whose every failure is quarantined while nothing
  passed, all fail the gate (REL-21).
- **Streamed Playwright runs belonged to no project (REL-14).** The reporter sends `LUPIN_PROJECT`.
- **Home mixed branches, ignored the flaky allowance and counted every project's quarantine
  (REL-15, REL-18).** It reads the release branch, detected from git or set in Settings.
- **One flaky test failed a run twice (REL-19).** A flaky result counts as passed; the default
  policy allows 5% flaky tests.
- **Auto-quarantine re-quarantined a test it had just released (REL-21).**
- **The CLI read no GitLab or Jenkins variables, and the reporter none of GitLab's (REL-7,
  REL-11, REL-17).**

### Added

- **`pnpm release:readiness`**, the release as data (`docs/quality/release-journeys.json`):
  seven journeys and seven connectors, each naming the specs that prove it.
- **Journey specs**: onboarding to an exact grade, CI ingestion through the packed CLI and
  reporter, the release verdict on Home, AI-era signals (eval regression, agent-config scan),
  failure triage, the MCP server over HTTP and stdio, and a 50 000-test suite.
- **Connector fakes** for all seven platforms, built from their public API documentation, and the
  opt-in **live connector probes** (`connectors:live`, `.github/workflows/connectors-live.yml`).
- **`pnpm tools:smoke`** and the **CI tools matrix**: the packed tarballs on ubuntu, windows and
  macos, with Playwright 1.40.0 and latest. The reporter declares `@playwright/test >= 1.40.0`
  as an optional peer.
- **`pnpm dogfood`**, nightly: Lupin grades its own repository through the packed CLI.
- **`pnpm upgrade:rehearse`**, in the release gate: from the published 4.1.0 zip to this release
  and back to the backup.
- **Docs**: your first release verdict in thirty minutes (GitHub Actions, GitLab, Jenkins),
  connectors and their verification levels, the 4.x upgrade, and what 5.0.0 does not do yet.

### Changed

- **Breaking for scan-only pipelines:** `lupin gate` fails a commit with no uploaded test results.
  Add `--allow-no-tests`, or the action input `allow-no-tests`.
- The AI provider settings no longer say a provider powers chat; no chat screen exists.

## 4.1.0 - 2026-11-12 - the console, simplified

### Added

- **Quarantine decisions from the list (plan task 1).** Approve, reject and release on each row,
  with a required reason, audited; a viewer sees the controls disabled with who decides. A
  failing test in run detail opens the quarantine form filled in.
- **Rerun failed tests (task 2).** Beside Retry run, a rerun of the failed tests only, for
  Playwright and generic-command jobs; the new run links to the one it reran. Flaky tests are
  not included.
- **An issue from a failure cause (task 3).** Each cause on Tests opens a Jira or GitHub issue,
  or links the one it already has. `GET /api/v1/projects/:id/cluster-issues`, viewer.
- **Edit a scheduled report (task 4).** `PUT /api/v1/report-subscriptions/:id`, admin. A delivery
  already queued sends with the edited settings.
- **Release sign-off on Home (task 5).** Ship or hold per project and commit, with a reason and the
  verdict the server computed; shipping against no-go needs an admin and is labelled an override.
  Not yet in the cockpit report or `lupin gate --post`.
- **Token expiry, rotation and scopes (tasks 6, 7).** A token can expire (90 days by default in
  the UI), rotate with a day's grace, and carry a subset of its role's permissions; the role
  guard refuses a request whose area needs a permission the token lacks. Per-project roles are
  deferred.
- **A request budget (task 8).** 600 requests a minute per access token, and per client sending
  none (`LUPIN_API_RATE_LIMIT`, 0 turns it off), answered with 429 and `retry-after`. Probes and
  the reporter ingestion routes are not counted.
- **An outbound address guard (task 9).** Webhooks, notification bridges, the Jira base URL and
  URL settings are refused when their host resolves to a private, loopback, link-local or
  metadata address, on save and before each send. `LUPIN_OUTBOUND_ALLOW` names what a LAN
  install needs. **A Signal or email bridge on the LAN now needs an entry there.** URLs set in
  the environment are not checked.
- **Vault keys at 600,000 PBKDF2 iterations (task 10).** Older entries open at their recorded
  count and are re-sealed on their next write.
- **Stored failure causes (task 11).** A job clusters each workspace's last 90 days every five
  minutes (`LUPIN_CLUSTER_JOB_INTERVAL_MS`) and the Tests page reads the stored causes, with
  first seen, last seen, occurrences and runs.
- **Known failures (task 12).** A known-issue label takes a reason when there is no issue to link,
  and the cause shows it on every later occurrence; it is still counted as a failure.
- **Trend rollups (task 13).** Daily rollups per project serve any trend window at the same cost,
  and `GET /api/v1/dashboard/analytics/trend?from=&to=` serves a custom range of up to 366 days.
- **Run retention (task 14).** `GET`/`PUT /api/v1/retention` (viewer / admin) sets how many days a
  workspace keeps runs; an hourly sweep removes older runs with their results and artifact bytes,
  keeps any run with an artifact under legal hold, and audits what it removed. No screen yet.
- **14 dormant tables dropped (task 15).** `0066_drop_dormant_tables.sql` refuses to drop a table
  that holds rows unless `lupin.allow_drop_nonempty` is `on`; the legacy importer reports them as
  skipped.
- **Evidence-backed gate domains (task 16).** Security, accessibility and performance are decided
  from the run's own commit: the latest SARIF and axe reports' open findings against a policy
  rule's `maxSeverity` (default `high`), ZAP scans and k6 thresholds uploaded for the commit. A
  domain with no evidence stays `not_configured` (invariants GATE-1, GATE-2).
- **ZAP baseline scans (task 17).** `POST /api/v1/agents/security/scan` queues a baseline scan of an
  allowlisted target on a runner with the `zap` capability; the report is read by the ZAP adapter.
- **axe runs (task 18).** A Playwright job with `configuration.axe: true` uploads the axe report its
  fixture wrote (`LUPIN_AXE_RESULTS_PATH`) to the health door; no report fails the run.
- **Runner images (task 19).** The k6, Playwright and ZAP images install their tool and run as a
  numeric non-root user; the compose runner drops every capability.
- **Maturity from the upload door (task 20).** Every producer the reporter door reads is listed with
  import evidence, so ZAP no longer reads as absent.
- **Five more result formats (task 21).** CTRF, Jest, Vitest, pytest-json-report and Mochawesome
  (Cypress) reports are read natively by the reporter door and `lupin test`, keeping retries.
- **MCP QA read tools (task 24).** `list_runs`, `get_test_history`, `list_quarantine`,
  `list_failure_causes`, `get_change_risk` and `list_signoffs`.
- **A monthly model budget (task 36).** `LUPIN_AI_MONTHLY_TOKEN_BUDGET` stops this install's own
  model calls once the month's tokens are spent, with `BUDGET_EXHAUSTED`; the copilot falls back
  to its rules.
- **Test output is untrusted (task 37).** Failure messages sent to a model are fenced as data, and
  a narration that links, adds code, or copies them verbatim is discarded for the rules' text.

- **Change risk.** Every pull request the gate sees gets a level and a score that is the sum of
  stated factors, each with its own sentence: authorship, size, tests touched, diff coverage,
  new findings, failed and flaky tests, human approval, evals, how far the change reaches, and
  tampering. Missing test results or diff coverage make a change `unknown`, never low. Reported
  in the sticky comment, a `lupin/change-risk` check run with line annotations, a risk column and
  filter on Pull requests, the pull request's own page and Home; blocking only when
  `health.risk.blockAt` is set. `GET /api/v1/projects/:id/pull-requests/:number/risk`, viewer.
- **`lupin diff-guard`** reports changes that weaken the tests (deleted tests, added skips,
  removed or loosened assertions, lowered thresholds, CI steps that cannot fail, added retries)
  from the job's own diff, sending kinds, paths and line numbers and never a line of source.
  `POST /api/v1/projects/:id/health/diff-guard`, uploader.
- **`lupin gate --post`** posts the gate's status, check run and comment with the job's own
  `GITHUB_TOKEN`, for an install that holds no GitHub token (a LAN install).
- **SDLC phases.** Every synced pull request is placed in plan, code, test, review and release,
  each done, in progress, not yet, skipped or not measured with its reason and hours. A pull
  request's page shows its strip, Repository 360 the bottleneck and what is stuck, and Portfolio
  every repository's shape per phase. A phase with no evidence is never done, and a skipped one
  adds to the change risk. `GET …/pull-requests/:number/phases`, `GET …/phases`,
  `GET /api/v1/portfolio/phases`, viewer.
- **Pace.** Repository 360 shows, per week, changed lines and their AI share, new tests per
  1,000 lines, and the untested-change debt, which never goes down. Unmeasured coverage is counted
  apart, never as covered. `GET /api/v1/projects/:id/pace?weeks=`, viewer.
- **The briefing.** What happened over a window, for one repository or all of them, in five
  sections, every line naming its evidence: a card on Home's Release view, `/dashboard/briefing`,
  a "While you were away" block in every scheduled report, and the MCP tool `get_briefing`.
  **Word it for me** asks the configured model to reword the lines; a wording that cites a line
  that is not there, or uses a number its lines do not say, is thrown away with the reason.
  `GET /api/v1/projects/:id/briefing` and `GET /api/v1/portfolio/briefing`, viewer.
- **Good shape or bad shape, at every level.** A zoom bar on Portfolio, Repository 360 and a
  pull request's page shows each level above you with its verdict (Good, Caution, Bad, Not
  measured) and the reason and age of the one you are on. A signal not measured, or evidence
  older than seven days, is never Good. `GET /api/v1/projects/:id/shape`,
  `GET …/pull-requests/:number/shape`, `GET /api/v1/portfolio/shape`, viewer.
- **GitHub App.** An admin pastes an app's ID and private key under Settings → Integrations, and
  the server posts statuses, check runs and comments as the app, with an hour-long token per
  repository it is installed on. A project's own token still wins.
- **GitLab CI.** Every `lupin` command reads GitLab's own variables, and `lupin gate --post`
  in a GitLab job posts the verdict as a commit status and the gate's comment as one merge
  request note, with a project access token that never reaches Lupin.
- **`lupin impact`** prints the tests a change needs first: the test files it touched and the
  tests named after the source files it touched, with the changed sources no test is named after.
  It runs in the job and sends nothing; `--format paths` feeds a test runner directly.
- **Quiet hours for scheduled reports.** A schedule can name hours, in its own timezone, when
  nothing is delivered; a report due inside them is queued and sent when they end, and while
  one waits a later one is folded into it rather than piling up behind it.
- **The scheduled report says which tests** turned flaky, started failing, got fixed or slowed.
- **The copilot.** "Explain this run" (or `e`) on a failed run answers from the run's own
  results, groups the failures by cause and links every test it names. Its proposed actions
  (retry the failed tests, quarantine a flaky one) run only after one confirmation, through the
  same guarded routes as the page's buttons. Type a question in the command palette and choose
  "Ask Lupin" to open a side panel that keeps the thread. Without a configured model the answers
  are rule-based: `POST /api/v1/copilot/explain` and `POST /api/v1/copilot/ask`, both viewer.
- **Run detail** groups its failures by cause, folds the passes, and links the branch's last
  green run and the run it first failed in.
- **Home** has two views, Triage and Release, on the same verdict.

### Changed

- **A gate every workspace shares is changed only by an installation admin.** Creating,
  editing or removing a quality gate with no workspace (the default gate and every gate the
  dashboard creates) needs the same permission as an installation-wide setting, and answers
  `403 INSTALLATION_ADMIN_REQUIRED` otherwise. A workspace never sees, edits or removes another
  workspace's gate. Each gate now carries `scope` (`installation` or `workspace`), Settings →
  Quality gates offers Save only where it would be accepted and says who can change the rest,
  and the audit row names the caller instead of `anonymous` (ledger MNT-170).
- **Every dashboard decision names who made it.** A run status change is now audited (the
  production install recorded none), under the authenticated caller rather than an
  `x-actor-id` header anyone can send, and is refused with `409 RUN_STATUS_TERMINAL` when the
  run finished in the meantime instead of being revived. Quarantine creations, approvals,
  rejections, releases and removals are recorded under the caller, not `anonymous`
  (ledger MNT-171).
- **A fault no longer reads as "not configured".** A GitHub App that GitHub refuses or cannot
  reach, a corrupt stored app, a failed read of a project's token, a delivery sync that fails
  after its `202`, and a CODEOWNERS read that fails are each logged with their cause; the
  fallback behaviour is unchanged (ledger MNT-172).
- **A break-glass sign-in that cannot be audited is refused** with `503
DEPENDENCY_UNAVAILABLE`, and any other audit row the database refuses is reported on stderr
  instead of being dropped (ledger MNT-173).
- **One API process per database is checked.** A second production API against the same
  database is refused at boot, and warned about elsewhere (ledger MNT-175).
- **Smaller fixes.** The OIDC discovery cache is bounded and no longer keys on client secrets,
  and the sign-in flow cookie is parsed against a schema (MNT-174). `GET /api/v1/schedules`
  lists what `POST` stored (MNT-176). A dead second scheduler is gone from
  `@lupin/orchestration` (MNT-177). The flaky leaderboard is held to the flake-cost model by a
  test (MNT-178). The authz matrix no longer carries a `workspaceScoped` column it could not
  measure (MNT-179).
- **The docs say what the product does.** The composition root no longer says the API has no
  authentication (MNT-180). The guides name Allure, email, `diff-guard` and `impact`, point at
  Settings rather than Map, and a test holds them to the contracts; the capability register
  splits ZAP import (real) from a ZAP producer (missing) (MNT-181). The integration maturity
  table names the k6 and Bruno adapters (MNT-182), and `AGENTS.md` describes this tree
  (MNT-183).
- **One address per page.** Access, Members, Audit trail, Deployment and Reports live under
  Settings; their old addresses redirect there. The command palette offers only pages the
  signed-in role can open, "Can we ship?" opens Home, and every `g` shortcut opens the page its
  name says (ledger MNT-184).
- **Destructive actions ask first.** Revoking a token, disabling or removing a member, and
  removing the GitHub App, a project token, a quality gate, a channel or a scheduled report
  each open a confirmation; revoking, removing a member and removing the app also ask for the
  name to be typed (ledger MNT-185).
- **Links stay in the app.** Following a link to another page no longer reloads the whole app
  (ledger MNT-186).
- **Failures are said.** When your role cannot be read, the sidebar says so and offers a
  retry instead of quietly hiding the admin pages; the sign-in screen says when it could not
  check for single sign-on (ledger MNT-187). The run list stops polling a hidden tab and backs
  off to a minute while the API fails (MNT-188).
- **One set of form controls.** The launch and quarantine forms, the runner and toolbox
  filters, the copilot follow-up, the GitHub App key and two checkboxes use the library
  controls, so every field has the same height and focus ring (MNT-189). Quarantine copy is
  in sentences, and artifact sizes read as `1.5 KB` (MNT-190).
- **Every table has a name**, so a screen reader can tell them apart; a long artifact list on
  a run is paged; run detail is split into its panels (MNT-191).
- **An unused run explorer is gone**, and the capability register cites the screens people
  use (MNT-192).
- **The database tooling describes the database.** The Drizzle snapshot is current, so
  `pnpm db:generate` no longer would rewrite 55 migrations and `pnpm db:check` checks today's
  schema (MNT-193). Every query the worker sends is checked against the migrated schema, so a
  renamed column fails a test instead of a production run (MNT-194).
- **Release readiness follows the default quality gate.** Changing it on Settings → Quality
  gates now moves the readiness bar, and the page says what a gate does (MNT-203).
- **Housekeeping.** Shared dependencies come from the catalog (MNT-198), local working files
  are ignored (MNT-199), three tests no longer wait on the clock (MNT-200), a nightly with no
  quality report fails (MNT-201), and CI builds once per commit (MNT-202).
- **The install survives a reboot.** Every long-running service restarts on its own and has
  a memory and CPU limit, so a runaway runner cannot starve the database; the web and edge
  images report their health (MNT-197). Third-party images are pinned by digest, and
  Dependabot now watches the compose files (MNT-196).
- **One project scope.** A **Project scope** menu at the top of the sidebar chooses which project
  the pages are about, kept in the address (`?project=`) and remembered in the browser; every
  sidebar link to a page that reads it keeps it, and on the icon rail it is a button naming the
  scope. Home's own project menu is gone, and Home and the project screens no longer remember two
  different choices.
- **One sidebar.** Every place is a group in one collapsible sidebar, and the tab rows are
  gone; Settings swaps the sidebar to its own list with Back to Lupin. On a phone the same list
  opens as a drawer. Pages open on their content; the title is kept for screen readers.
- **Status** is one pill everywhere, a shape and a word as well as a colour; Flaky reads
  Unstable. The Runs group counts the runs that need you.
- **First run** is a full-screen setup at `/setup`: repository and first run first, then the
  optional steps, with Do this later. Unfinished setup is a Finish setup chip in the sidebar.
- **One focal point per page.** The status band leads with the first thing to do and the page's
  one primary button; the list starts at the second. Runs read by status and branch, the daily
  bars show every day, and a disabled button is a quiet outline.
- **Premium pass.** Deeper, more saturated glass on the chrome; numbers and verdict words in
  Inter Display; one flat card for every page surface.
- **Five places.** The navigation is Home, Runs, Tests, Health and Settings; Health keeps four
  tabs and puts the rest under More. Every older address still opens the page it always did.
- **Type and colour.** Inter and JetBrains Mono replace Geist; the accent is blue, not violet.
- **Home** is the release verdict and what needs you, nothing else. The setup checklist moved
  to Settings, and the product's numbers (score, metrics, pace, the report) to Health, under
  Details.
- **The status band.** Runs, Tests, Health and Delivery open on one compact band: a mark, the
  verdict, one reason, the numbers and one action. The Runs page shows its run table open, full
  width, with no tile row or second run list beside it.
- **One button system.** At most one solid button per screen; a link drawn as a button is the
  new `ButtonLink`.
- **Lupin's palette is the default**; the OpenCode palettes stay in Settings.
- **Status marks** have a shape per state as well as a colour.

### Removed

- **Focus mode**, the **QA roles** and the sidebar's recent-runs list. A setting stored by an
  older build is ignored.

### Fixed

- **The ZAP report is sized and read through one file handle**, so a report that changes after
  the size check is still held to `artifactMaxBytes` (CodeQL `js/file-system-race`).
- **Every list the new services put into one query is bounded.** Briefing assessments and a
  change's paths are read 500 at a time; the phase reads keep the limits their callers apply.
- **Setup, the Toolbox and Portfolio fit the screen.** A long setup step scrolls inside the page
  instead of the whole window, the Toolbox's six goals scroll across on a phone, and a table's
  hidden caption or the phases table no longer makes Portfolio scroll sideways.
- **The cockpit report and the pace chart use the current colours** of the neutral planes.

## 4.0.0 - 2026-10-30 - the product is Lupin, with a redesigned console

The product is renamed to **Lupin** everywhere, and the console takes the Lupin site's look.
There is **no upgrade path from 3.x**: every name an install depended on has changed, so a
3.x install is replaced by a fresh 4.0.0 install, not upgraded in place.

### Changed — the rename

- **Packages** are `@lupin/*`. The CI CLI is `lupin`; the TUI is
  `lupin-tui`. `tools/lupin-cli`, the CI action `.github/actions/lupin-health`, and the
  edge scripts carry the new name.
- **Environment variables** are `LUPIN_*`, all 64 of them, in the API,
  the CLI, the runner, the start scripts and the `.env` they write.
- **Access tokens** start `lup_`. Tokens issued by 3.x are not accepted.
- **Cookies** are `lupin_*`, so every browser signs in again. The webhook signature header is
  `x-lupin-signature`, the MCP server is `lupin`, the API title is "Lupin API", and the
  metric is `lupin_http_requests_total`.
- **Database and infrastructure**: the Postgres database and role are `lupin`, the compose
  project is `lupin`, images are `ghcr.io/sergey-bar/lupin-*`, and the artifact bucket is
  `lupin-artifacts`.
- **Repository URLs** point at `Sergey-Bar/Lupin`.
- A retired-name gate (`scripts/lib/product-name.test.mjs`) fails on the old name in any
  case, with three files exempt by path and stated reason.

### Changed — the design system

- **Colour.** The Lupin violet is the accent — focus, links, the active state and the one
  primary fill — on a near-neutral plane with the violet's undertone in dark and warm paper
  in light. Every colour is declared in OKLCH, and text tokens are held to an APCA floor
  beside the WCAG 2 ratio.
- **Type.** Geist and Geist Mono replace Archivo and JetBrains Mono, committed once and shared
  with the site, with measured fallback metrics and per-step tracking in place of an optical
  axis.
- **Shape and depth.** Controls are 44px at a 6px radius; page surfaces use the 8px panel
  radius and overlays keep 12px. Overlay shadows are layered neutral stacks.
- **Motion.** Arrivals settle on a CSS `linear()` spring; every navigation is a view
  transition, and a run's row morphs into its detail heading. Reduced motion — the OS
  setting or the console's own — now also stops view transitions and literal durations.
- **Translucency, narrowly.** One `surface-translucent` material for the palette, dialogs,
  popovers and toasts, opaque by default and under reduced transparency, more contrast and
  forced colours, legible over any backdrop. The four primary routes still composite nothing
  at rest.
- **The shell.** The "Lupin." wordmark and the site's favicon; sentence-case headings.

### Fixed

- `Input`, `Select` and `Textarea` drew their only edge in the decorative border, below the
  3:1 WCAG 1.4.11 requires; they now use the strong border.
- `site:doctor` check 8 read only `custom.css`, so sixteen literal colours in `lupin.css`
  passed; it now reads every site stylesheet and catches colour functions as well as hex.
- The in-app "reduce motion" setting only scaled the motion tokens, so literal durations kept
  animating; it is now the same clamp as the operating-system setting.

### Added

- Adding a test to quarantine is optimistic: the row appears at once, marked "Saving…", and a
  refusal takes it out again and reopens the form with the text kept.
- Tests for the `now` and `gaps` routes, which had none.

### Before you install 4.0.0

- Remove the 3.x install (`.\start.cmd uninstall --purge` or `./start.sh uninstall --purge`)
  after taking a backup you may want to keep for reference, then install 4.0.0 from the
  release zip.
- Move any CI configuration to the `LUPIN_*` variables, reissue access tokens, and call the
  `lupin` CLI and the `lupin-health` action.

## 3.1.1 - 2026-10-27 - upgrades from 3.0.0 start again

### Fixed

- **An install upgraded from 3.0.0 with `./start.sh update` did not start (3.1.0).** `update`
  keeps the old install's compose file and changes only the image. The 3.0.0 compose file sets
  `HOST=0.0.0.0` and does not pass `LUPIN_BIND`, and the 3.1.0 API read that wildcard as
  "reachable from other machines with no login" and refused to start. A wildcard `HOST` names no
  machine (it is how every container listens), so with no `LUPIN_BIND` it now reads as
  loopback and the API logs a warning that the exposure is unknown. An explicit `LUPIN_BIND`,
  and a concrete `HOST` such as `192.168.1.5`, are enforced exactly as before. The start scripts
  still refuse an exposed bind before anything starts, and the 3.1 compose file passes the real
  one. **Given up:** an API image run on its own with only `HOST=0.0.0.0` now starts with a
  warning, as it did in 3.0.0, instead of refusing. If you were relying on that refusal, set
  `LUPIN_BIND`.
- The release workflow's upgrade job now also starts from 3.0.0, not only the previous release,
  so a compose file older than the API can no longer slip through unexercised.

If you ran `update` to 3.1.0 and the stack is down, run `./start.sh update --version 3.1.1`. The
3.1.0 migrations have already been applied; they are additive and 3.1.1 includes them.

## 3.1.0 - 2026-10-27 - test intelligence you can read and self-host

### Added

- **Test intelligence.** One test identity (`file › describe › title [project]`) across every
  producer, so one test in two Playwright projects is no longer one flaky test. Quarantine now
  gates: a quarantined failure excuses itself (`ready_with_warnings`, `quarantine:EXCUSED`)
  without rewriting the run, and `lupin test` exits 0 only when the server confirms it. An
  optional per-project policy (`off`, `suggest`, `auto`) quarantines on retry-pass or
  same-commit evidence and releases after 20 clean passes. Per-test history
  (`GET /api/v1/dashboard/tests/history`, `/dashboard/test`) and triage labels on failure causes.
- **`@lupin/playwright-reporter`** streams a run and uploads failure traces, screenshots and
  videos (`POST /api/v1/reporter/runs/:runId/artifacts`; artifacts need database mode).
- **`lupin shard`** and `POST /api/v1/projects/:id/shards/plan`: duration-balanced CI shards.
- **Allure importer**: `format=allure-results` on the upload door.
- Every workspace package is now MIT; `@lupin/cli` and the reporter are publishable
  (`npm-publish.yml`; the publish step needs an `NPM_TOKEN` secret and has not been run).
- **LAN mode** (`LUPIN_LAN_MODE=1`). One machine serves every laptop, phone and tablet on
  the network, Linux or Windows Docker Desktop: sign-in on every route, HTTPS from a local
  certificate authority (`start lan-cert`), device pairing with a six-digit code or QR, a
  client allowlist (`ALLOWED_CLIENT_CIDRS`), a cross-site request check, and remote runners
  that refuse plain HTTP to another machine. See `site/guide/lan-mode.md`.
- **Scheduled reports** to Slack, Microsoft Teams (Workflows), Telegram, WhatsApp (Cloud
  API templates), Signal (`signal-cli-rest-api`, optional compose profile) and a built-in
  inbox: daily, weekly or custom cron in any timezone, with preview, test send and
  delivery history. Four new connector packages. See `site/guide/notifications.md`.
- **Now**, the new landing page: at most five things that need attention, worst first, each
  with one action. A one-number status line on Now and Portfolio, toasts, focus mode,
  compact density, reduced motion, and keyboard shortcuts (`g n`, `g r`, `j`/`k`, `?`).
- OpenSSF Scorecard (weekly), a CycloneDX SBOM attached to every release, and grouped
  weekly Dependabot updates for minor and patch versions.

### Changed

- A non-loopback bind with no sign-in **refuses to start**; it used to print a warning. This
  includes running the API image on its own (`HOST=0.0.0.0`): set `LUPIN_BIND` to the
  address the container is published on, or `LUPIN_LAN_MODE=1`.
- `pnpm verify` runs each check once: 14 steps instead of 17, and about 27% faster on the
  reference host (474 s to 345 s). `scripts/lib/gate-duplication.mjs` fails if work is
  repeated again.

### Fixed

- The token sign-in limiter keyed on a client-chosen `X-Forwarded-For` (ledger LAN-1).
- Session cookies now follow how the request arrived behind a TLS proxy (LAN-2).
- `ACCESS_CONTROL=enforced` now guards every route, not only the project routes (LAN-3).

## 3.0.0 — 2026-10-23 — the agent domains run

Browser, API and load runs can now be started through `POST /api/v1/agents/:domain/run`.
Each queues a real job on the existing run pipeline and answers `202` with a `Location`,
where before every pair answered `501`. This is a major release because that contract
changed and because migration `0030` drops three tables. To upgrade an install, run
`start update`; migrations run on start and data volumes are kept. The release workflow
now proves that path: it installs the previous release, updates it, and signs in with the
same key.

### Added

- **Browser, API and load domains** (ledger X-3, BK-1). `browser.run` executes a Playwright
  project, `api.run` runs a Bruno collection, `load.run` runs a k6 script with bounded VUs
  and duration. All three go through `packages/tool-sdk` and one shared run-submission
  service, are bound to the configured workspace, and are claimed by the production runner
  image, which now carries Bruno and k6. `scan` and `generate` stay `501` with a reason.
- **`packages/tool-sdk`**: operation declaration, registry dispatch and error
  classification for agent adapters.
- **Quality instruments** that found real defects: `pnpm capability:evidence` (a
  capability row is `unverified` when its evidence is gone), Stryker mutation testing with a
  score ratchet (all five core packages are above 75%), property tests for the stated
  invariants, and a generated authorization matrix (`pnpm authz:check`).
- A test that installs the previous release and updates it to the one being published.

### Fixed

- **MNT-135 to MNT-137, MNT-140, MNT-141** — found by running real `bru` and real `k6`: a
  passing Bruno request read as unobserved, a breached k6 threshold was never a verdict, and
  a clean run read as failed.
- **MNT-150** — the production runner image advertised `k6` but not `api`, so an accepted
  `api.run` could never be claimed.
- **MNT-40 to MNT-45** — the terminal sent the copilot question with no body, a test script
  named `test:unit` was classified as integration, a TOML dependency array ended at the first
  extras marker, a Python repository with only `requirements.txt` was unrecognised, two
  frameworks on one manifest line were folded together, and run order was read from random
  UUIDs.
- **MNT-100, MNT-101** — a state named after an `Object.prototype` member threw, and retry
  backoff had no ceiling.
- **MNT-91** — mutation testing found untested branches in auth, orchestration, runner-sdk
  and shared-contracts, including the administrator check.
- **MNT-25** — a runner stopped mid-refresh exited before saving its rotated token (this
  was also the flaky test).
- **MNT-50, MNT-51** — three capability-register rows were unreadable by every gate, and
  two said no k6 or ZAP adapter exists when both did.

### Changed

- **Migration `0030` drops `results`, `blob_shards` and `api_keys`**, which were superseded
  and had no reader. It refuses to run, naming the table, if one still holds rows unless
  `lupin.allow_drop_nonempty` is set. Anything reading them directly must stop.
- The runner advertises `playwright`, `chromium`, `api` and `k6` in the image
  (`RUNNER_CAPABILITIES`), and `playwright,chromium,api` by default elsewhere. Set it
  explicitly if you run a runner outside the image. `RUNNER_K6_SCRIPT_ROOT` and
  `RUNNER_API_COLLECTION_ROOT` choose where scripts and collections are read from.
- Agent `POST` bodies over 64 KB are refused as invalid input.
- The complexity ceiling moved from 15 to 12 and the Effect bootstrap moved to 4.0.5, with
  Node 24.22.1 and in-range updates. The documentation site now runs its doctor before
  deploy.
- PostgreSQL stays on 16. 18 was rehearsed; an in-place major upgrade needs a dump and
  restore that is not provided, so the compose image was left alone and the evidence is
  recorded on DEP-5.

### Known limits

- `security` and `mobile` still answer `501` (ledger BK-2).
- The nightly mutation job has not yet run on a GitHub runner; its floors were measured on
  Windows. The Stryker Vitest runner needs a two-line patch on Vitest 5 until upstream fixes
  it (MNT-90).
- Complexity is at a ceiling of 12, not the 10 the quality roadmap names, and the
  loading/empty/error/partial state matrix for every console route is not built. Q-1 and
  UI-1 stay open with these recorded.

## 2.5.0 — 2026-10-22 — download and run

Lupin can now be installed by downloading one zip from the release page and running
`start`. Every release publishes amd64 and arm64 images, the bundle and its checksum from
a `v*` tag. Getting there meant making the production stack boot at all.

### Added

- **One-download install.** `lupin-<version>.zip` holds the compose file, the start
  scripts (`start.cmd`, `start.ps1`, `start.sh`), `.env.example` and a quick start. `start`
  creates the secrets once, pulls, starts, waits for ready, opens `http://localhost:8080`
  and prints the sign-in key; `stop`, `status`, `logs`, `update` and `uninstall [--purge]`
  do what they say. See [Install](../site/guide/install.md).
- **Published images** on `ghcr.io/sergey-bar/lupin-*`, multi-arch, with an SBOM and a
  build-provenance attestation, from `.github/workflows/release.yml`
  ([ADR-013](./adr/013-published-images-and-a-release-bundle.md)). The release ends by
  installing itself from the release page on a clean runner.
- **`pnpm compose:boot`** and a `Compose boot` job start the production stack from nothing
  on every pull request; a `Start scripts on Windows` job runs the start scripts under
  PowerShell 7, Windows PowerShell 5.1 and `sh`.

### Fixed

- **MNT-19 (Critical)** — the production stack could not boot: the API refuses to start
  without `LUPIN_INSTALLATION_KEY` and compose never set it.
- **MNT-20** — that key was never read; sign-in used `LUPIN_API_KEY` instead.
- **MNT-21 (Critical)** — `minio/minio` no longer exists on Docker Hub, and
  `pull_policy: never` hid it. SeaweedFS replaces it and creates the bucket on start.
- **MNT-22** — the edge proxy sent `/` to a port nothing listened on.
- **MNT-23 (Critical)** — both nginx images exited on start (pid path, root-owned tmpfs).
- **MNT-24** — runtime images shipped the monorepo and its dev dependencies.
- **MNT-25** — a runner stopped mid-refresh exited before saving its rotated token; the
  flaky test that should have caught it is now deterministic.

### Changed

- The production stack publishes **one port**, `127.0.0.1:8080`, through the edge proxy.
  `LUPIN_PORT` and `LUPIN_BIND` change it; the start scripts warn when it is opened
  beyond the machine, because the install has no login.
- Images are production-only: the API image went from 2.32 GB to 454 MB, the worker from
  2.74 GB to 242 MB. `db-migrate.Dockerfile` is merged into `migrate.Dockerfile`.
- `.env.compose.example` replaces the two MinIO root-credential variables with
  `OBJECT_STORE_ACCESS_KEY_ID` / `OBJECT_STORE_SECRET_ACCESS_KEY` and adds
  `LUPIN_INSTALLATION_KEY`.

## 2.4.0 — 2026-10-22 — open items from 2.3.0 closed

Closes every item 2.3.0 left open, except the three majors held back on recorded
decisions. Each fix was tested first and has a row in `docs/quality/findings-ledger.json`.

### Fixed

- **MNT-14** — no schedule could ever enqueue a fresh run: the worker's job insert left
  out the NOT NULL `timeout_ms`.
- **MNT-15** — the database and the Drizzle schema disagreed on six foreign keys and two
  indexes (migration `0027`); a test now requires zero drift.
- **MNT-16** — a bootstrap key that collided with another installation's was reported
  as `revoked` rather than `claimed_elsewhere`.
- **MNT-17** — 28 workspace-scoped tables had no hard tenancy boundary, and four live
  paths read across workspaces, including the run-scoped artifact download (migration
  `0028`). `pnpm tenancy:check` now reports 0 debt.
- **MNT-18** — seven NOT NULL tenant columns had no foreign key onto `workspaces`
  (migration `0029`).
- **MNT-7** (remaining half) — the login limiter trusted a client-chosen
  `X-Forwarded-For`. It uses the TCP peer unless `TRUST_PROXY=true`, then the last hop.

### Changed

- Six majors: Vite 8, Vitest 5, Storybook 10, `@hono/node-server` 2,
  `@sentry/vite-plugin` 11, `@testing-library/jest-dom` 7. TypeScript 7, Effect 4 and
  `@types/node` 26 stay held back (`DEP-4`, `DEP-3`, `RUNTIME-1`).
- Coverage floors raised with new tests, never lowered: runner, worker, migrate-cli, db
  and ui.
- `pnpm migrate:plan` / `migrate:validate` are documented as the legacy SQLite import
  tools they are; `tools/migrate-cli` takes `--workspace`.
- The repository root went from 50 entries to 33: tool configs moved to `.config/`,
  community files to `.github/`, the changelog to `docs/`, and compose to `infra/compose/`.

## 2.3.0 — 2026-10-21 — maintenance and public documentation

A full maintenance pass: a measured baseline, a code review of every package, thirteen
defects fixed test-first, dependency updates, a cleaner layout and documentation written
for QA engineers and SDETs. Every fix has a row in `docs/quality/findings-ledger.json`.

### Fixed

- **MNT-1 (Critical)** — the runner capped every job's deadline at the 30 s lease left at
  claim time, so any suite longer than about 30 s ended `timed_out`.
- **MNT-2** — a timed-out or cancelled generic command could hang its runner slot; both
  adapters now end the whole process group and escalate to SIGKILL.
- **MNT-3** — a generic command that failed after its workspace existed leaked it.
- **MNT-4** — the runner's log cap counted characters, not bytes.
- **MNT-5** — repository-map nodes failed WCAG 2.5.3 Label in Name (found by axe 4.14).
- **MNT-6** — an overtaken quarantine decision was audited and reported as `resolved`.
- **MNT-7** — the login rate limiter never forgot a window, so memory grew without bound.
- **MNT-8** — the session cookie ignored `SESSION_TTL_HOURS`.
- **MNT-9** — the runs list showed "no runs" while a run streamed test events.
- **MNT-10** — runs the lease reaper ended were left without completion times.
- **MNT-11** — connector operations never applied their declared timeout.
- **MNT-12** — `unify:preflight` passed when git could not run.
- **MNT-13** — a ledger evidence test was run by nothing; a gate now checks every one.

### Changed

- 33 dependencies updated within their majors, and jsdom 24 → 30. One obsolete override
  removed; the other three re-tested and kept.
- `e2e/` and `performance/` moved under `tests/`, `runners/` under `infra/`.
- `locator_suggestions` gains `updated_at` (migration `0026`).
- New README, a QA/SDET guide on the documentation site, a README per package, issue
  forms and a pull request template. README version badges are now checked by a test.

## Unreleased — v3.0 groundwork

### Changed

**`RF-5` returns to `open`/`Blocker`, because the wave it was gating has landed.** The
row was `debt`/`Major` on a scope decision that was never written down as one: the tenancy
wave, W7, was recorded out of scope, so a deferral of the migration rehearsal had nothing
to sequence. Seven W7 rows were confirmed and fixed and five tenancy migrations shipped —
`0015_schedule_workspace_scope.sql`, `0017_outbox_workspace_scope.sql`,
`0018_chat_workspace_scope.sql`, `0019_sp_private_key_sealed.sql`,
`0020_connector_credentials_tenant.sql`. **The scope changed by shipping, and nothing
noticed**, because `removalCondition` condition (b) was a sentence and
`.github/review-rules/merge-gate.json` sets `blockingStatuses: ["open"]`, which makes
`debt` invisible to the merge gate by design. So the row's own claim that _the gate
notices rather than the roadmap_ was false as configured. Condition (b) fired on
2026-10-02 and the row is back in the `Blocker` band.

**The sentence is now a gate.** `docs/quality/wave-gates.json` records which rows gate
which wave together with the migrations that put that wave on disk. `checkWaveBlocks` in
`scripts/lib/merge-gate.mjs` fails a _deferred_ wave gate outright, RF-5 itself is caught
as an open Blocker by `checkLedger` and as §17's eleventh point by `pnpm status:10`, and
`pnpm findings:check` fails when the manifest stops describing the repository. The block
lives with the merge-time rules rather than in `verify`, because a defect only a
`pnpm migrate:rehearse` run can clear must not be a required check.

**What this does not do:** it does not run the rehearsal. `pnpm migrate:rehearse` still
has never been performed against a real installation, and until it is, `pnpm findings:check`
and `pnpm status:10` both report the block. That is the state the row is in, stated rather
than deferred a second time.

### Added

**A ledger row for the OCI release gate repair, which had none.** `pnpm oci:verify` could
never pass — it required a `built` manifest status and a `sha256` digest that nothing in
this repository ever wrote, compared that digest against `RepoDigests` on images that are
never pushed, and read the declared isolation out of the JSON that declared it. Commit
`726dfa9` rewrote it to compare a build record written by `oci:build` in the run that
built, against the image the runtime actually holds. **A gate that can never pass teaches
reviewers to read red as noise, so the repair is exactly the class of defect that needs a
row** — RF-6's own words: _a gate with no row is a gate that can be skipped silently._

### Fixed

**`RF-9` closed on a measurement.** k6 ran the committed scenario on the reference install
(i7-13650HX, 31.7 GB, PostgreSQL 16 in Docker) on 2026-10-21: p95 5.47 ms, p99 6.32 ms,
0 of 8049 requests failed. `tests/performance/thresholds.json` records it with `recorded: true`,
and the thresholds moved from `p(95)<500` / `p(99)<1500` to `p(95)<50` / `p(99)<150`. The
scenario now exports `p(99)`, which k6 evaluated but never wrote to the summary.
`scripts/lib/performance-thresholds.test.mjs` holds the record to the thresholds.

**`PERF-1` closed, and the rendering budget is a required check.** The budget had been
measuring the Vite dev server (8952 ms of LCP on the first route was compilation); it now
builds the web bundle and measures it under `vite preview`. The recorded ceilings are
`ceilingFor(observed)` — 3x for LCP and INP with floors, 2x for CLS, +2 long tasks —
because they are recorded on the reference install and compared on the CI runner, which
is ~1.7–2x slower. `test:render` is `pr-blocking`, and the nightly `Quality baseline` job
now builds and runs the package tests before aggregating, so it no longer fails every
night on missing `dist/` and coverage inputs.

## 2.2.0 — 2026-10-02

A version bump, three ledger rows closed on a measurement rather than an assertion, four
action bumps, a release gate that had never run and could not have passed, and two defects
it found on its first execution.

Nothing was consolidated to get here. `main` was already at `v2.1.0` with a clean tree,
and the five unmerged branches are stale duplicates rather than unlanded work — see the
gap notes below.

### Fixed

**Three semgrep rows, closed on a scan rather than on a commit message.** `SEM-2`, `SEM-3`
and `SEM-4` were recorded `open` while their fixes were verifiably in the tree. The ledger's
own standard is a run, so the number was taken from CI before the ledger was edited:
`Static analysis passed: semgrep and gitleaks reported nothing.` — semgrep 1.178.0 against
`.config/semgrep.yml` on `1129d26`, in the `Security and license audit` job of
[run 36962862652](https://github.com/Sergey-Bar/Lupin/actions/runs/36962862652).
**Zero findings.**

- `SEM-2` — the row's condition was zero blocking findings. It had 22 (16 from `SEM-3`, 6
  from `SEM-4`). It has none.
- `SEM-3` — the 16 `no-hardcoded-secret-literal` findings were all in test suites writing
  credentials as literals. All 16 now call the builders in
  `apps/api/src/test-support/synthetic-credentials.ts`, which is what AGENTS.md requires.
- `SEM-4` — the 6 `no-unbounded-list-in-query` findings now route through three guards that
  throw rather than truncate: `oneEventBatch` and `oneBatch` in
  `apps/api/src/execution/drizzle-execution-store.ts`, `oneBatchOf` in
  `apps/api/src/repositories/drizzle-run-repository.ts`. `.config/semgrep.yml` carries the
  narrowed discriminator, and `scripts/lib/semgrep-rules.test.mjs` proves each rule still
  fires on a hazard fixture and reports no safe twin.

`security:static` remains `pr-reporting`. Its graduation condition is now met on the
evidence rather than on a promise, but moving the tier is a separate recorded act with its
own test behind it, and this release does not make it.

**A test that passed or failed depending on how busy the machine was.** The release gate's
first-ever run failed on it, and that is the only reason it is written down. The launch
form's submit button renders a real `disabled` while a submission is in flight, and the
test clicked it a second time as soon as `createRun` had been _called_ — which is before
the rejection is handled and before the form re-enables. The click was dropped by the DOM,
so the assertion held only when the rejection happened to be processed before the next
poll. On a development host it does; under the gate's load it did not, and the `waitFor`
ceiling fired. The test now waits for the error alert, which is what "the first submission
finished" looks like from outside, and asserts the button is enabled before retrying — so a
form that surfaced the error and then left itself loading now fails rather than passing.
A probe held the rejection pending and read the button at the instant the old test clicked,
which reported `disabled: true` and one call on an idle host: the race was deterministic,
only its outcome was not.

### Changed

- **Four GitHub Actions bumps**, landed separately and each observed green before the next:
  `actions/checkout` 4.2.2 → 7.0.1 (#5), `actions/setup-node` 4.4.0 → 7.0.0 (#3),
  `actions/upload-artifact` 4.6.2 → 7.0.1 (#4), `pnpm/action-setup` → `fe02b34` (#2).
  The recorded red on those pull requests predates the 2.1.0 CI repairs and was not a
  verdict on the bumps. `actions/checkout` v6.1.0 carries a breaking change that blocks
  fork-pull-request checkout for `pull_request_target` and `workflow_run`; no workflow in
  this repository triggers on either, verified by reading the four merged files rather
  than by trusting the release note.
- **The changelog reattributed two of its own sections.** Both sections below were labelled
  `Unreleased` while describing work that had already shipped — the product rename inside
  `v2.1.0`, the unified migration inside `v2.0.0`. Each now carries the version it shipped
  in, and the bodies are untouched because they were accurate; only the headings were
  wrong. The `docs/migration/source-manifest.json` git blob hashes are deliberately
  unchanged, because renaming the evidence of the migration would falsify it.

### Fixed

**The OCI release gate could not pass, and a gate that can never pass is worse than no
gate.** `pnpm oci:verify` demanded two things that could not both be true. It required
`"buildStatus": "built"` and a `sha256:` digest in every runner manifest, and **nothing in
this repository ever wrote either** — `pnpm oci:build` ran `docker build` and discarded the
result — so the committed JSON carried a claim no build had made, and the only way to
satisfy the gate was to type the claim in by hand. And it required that digest to match the
image's `RepoDigests`, which only exists for an image pushed to a registry;
`docs/adr/006-single-node-single-tenant-self-hosted.md`'s distribution model builds on the
host that runs, so these images are never pushed and there was nothing to compare. It also
read the declared isolation out of the same JSON that declared it, which proves nothing
about the image that would run.

What replaced it asserts what is checkable, against the image the runtime actually holds:

- **A build record**, written by `pnpm oci:build` in the run that built, at
  `var/oci-build.json` — under `var/`, which is gitignored, because a record of what one
  host built is true of that host and not of the repository. The verifier compares it
  against the image it finds, so an image rebuilt, replaced or pulled between the two steps
  fails.
- **The built image's own configured user is not root**, read from the image rather than
  from a manifest that says so.
- **The manifest and the image are cross-checked**: the declared `user` must equal the uid
  the image runs as, and `network`/`readOnly` must declare complete isolation. Two
  independent sources, one of which is the built artefact.

**A registry digest is still compared whenever a manifest declares one**, so graduating
`runner.oci` from `mock` arms a stronger check rather than requiring the gate to be
rewritten. None does, because publishing these images is the thing that would arm it, and
the gate now says that in its own output instead of reporting an absent digest as a failure
of the images. **`runner.oci` remains `mock`**: the Dockerfiles are still no-op stubs, so
what is deployed is a build recipe and not a working runner. What changed is that the gate
now measures the thing that is real instead of asserting the thing that is not.

**The two OCI scripts had no test at all**, which is the whole reason a gate sat in
`verify:release` for the life of the repository without anyone noticing it could not pass.
The rules moved into `scripts/oci-checks.mjs` as a pure function, which is what makes them
executable without docker, and `scripts/lib/oci-images.test.mjs` covers the failing cases
as well as the passing one. Writing those tests found two bugs in the replacement before it
ever ran: the uid cross-check compared a number against Docker's `"65532:65532"` string and
would have failed every real build — the same never-passes condition it was written to
remove — and the root check passed `Config.User: "root"`, which runs as root.

### Verified: the release gate, for the first time

`.github/workflows/release-gate.yml` had **zero runs** on record, so neither of its two jobs
had ever executed as written. `pnpm verify:release` is `pnpm verify` plus `pnpm oci:verify`,
and `unified-ci.yml` is a decomposition of the same ground rather than the chain itself — a
release gate that has never been watched is not a gate. Dispatching it against this
release's own branch, before the merge, is also what makes the gate cover the tree the tag
points at rather than a tree built afterwards. **Both jobs are green.**

**The first run failed twice, and both were real.**

1. **A flaky test**, described under `Fixed` above. The same commit had passed it in
   `Unit and coverage` earlier the same hour, so the record on file said green and the tree
   said otherwise.
2. **A Dockerfile that could not build.** `infra/runners/k6/Dockerfile` ran `chown` against a
   base image that is already non-root, so `grafana/k6:0.57.0` refused it and the build
   died at step four of four. The `playwright` stub built, because `node:24-alpine` is
   root — which is why one of three worked and the defect read as a base-image quirk rather
   than an assumption. `USER root` now precedes the `chown` in all three, so the privileged
   step is explicit and the final `USER 65532:65532` still makes the image unprivileged.

**`pnpm verify:local` was not a substitute** and was not used: it sets the host-scanner
opt-in, which makes the static scan exit zero **without scanning**. A green that means
nothing is the exact failure this repository's gate design exists to prevent.

### Still open, deliberately

Ten rows are `open` and seven are carried as `debt`, each with an owner and a removal
condition. **No Blocker and no Critical is open** — `C-5` and `DB-1`, the two Blockers, are
both `fixed`.

- `open` — `C-4`, `G-5b`, `RF-6`, `RF-6a`, `RF-6b`, `RF-6c`, `RF-6d`, `RF-9`, `RF-11`, `PERF-1`.
- `debt` — `C-6`, `CAP-1`, `D-4`, `Q-1`, `RF-5`, `UI-1`, `X-3`.

`G-5b` is new in this release and is the one thing found here and not fixed: a pull
request opened on a branch whose commit already had a completed `pull_request` run produced
no run at all, twice, and reopening it did not produce one either, while
`workflow_dispatch` on the same SHA minutes later gave all thirteen jobs. **The cause is
undiagnosed**, so the row records the observation and the uncertainty rather than a guess.
The practical exposure is a branch that cannot be merged rather than one that merges
unverified — the failure looks like a hang, which is the same shape as `G-2b`.

`RF-5`, `RF-9` and `PERF-1` cannot be closed from a development host at all. Their harnesses
are complete and the evidence is missing: `RF-5` needed one real run against a real
installation, and the tenancy wave was gated behind it — **though the gate did not hold
before this release shipped; see Unreleased below.** `RF-9` needs observed k6 numbers,
and `PERF-1` needs a rendering baseline recorded on the reference hardware — a self-hosted
single-node install, which a GitHub runner is not.

### Known gaps

**`runner.oci` is still `mock`, and this release did not graduate it.** The gate is green
about the things that are real — the three images build, the built images run as uid 65532,
and each one matches its manifest — and says plainly in its own output that the registry
digest was not compared because a locally built image has no `RepoDigests`. Publishing these
images is what would arm that comparison, and ADR-006's distribution model does not publish
them: they are built on the host that runs them. So the digest check stays written, tested and
waiting, and graduating the capability means the images become real rather than the gate
becoming weaker.

What it reported before, recorded because the fix is only meaningful against it — six
failures, all three images, every one a field nothing wrote:

```
OCI verification blocked
- playwright: buildStatus is "unbuilt", expected "built"
- playwright: imageDigest is not a built sha256 digest
- k6: buildStatus is "unbuilt", expected "built"
- k6: imageDigest is not a built sha256 digest
- zap: buildStatus is "unbuilt", expected "built"
- zap: imageDigest is not a built sha256 digest
```

What it reports now, having been run against a real container runtime:

```
Not checked, because it is not available:
- playwright: no registry digest compared — built locally and never pushed, so there are no RepoDigests to check. Publishing the image is what would arm that check.
- k6: no registry digest compared — …
- zap: no registry digest compared — …
OCI runner images verified against the container runtime
```

**No package is published to a registry, by decision rather than by omission.** All 24
workspace packages are `private`; `npm publish` hard-errors on a private package. There is
no publish script, no publish workflow, and the old `publish-docker.yml` is on the obsolete
list in `scripts/unify-preflight.mjs`. Distribution is the OCI image plus a self-hosted
compose install, per `docs/adr/006-single-node-single-tenant-self-hosted.md`. Publishing to
NPM is a distribution-model change and not a release step; it needs its own plan.

**The five unmerged branches were deliberately not merged.** `origin/wave0/ci-gates` (38
commits not in `main`), `docs/readme-refresh` (3), `master` (172),
`migration/phase-0` (257), and `rescue/unified-platform-shell` all descend from `97134f9`,
which `main` does not contain — so `git branch --merged main` reports every one of them
unmerged and five branches of lost work appear to exist. Their content is on `main` by
another route, because history was reset at `55528b3` and the work was re-landed:
`apps/api/src/observability/sentry.ts`, `packages/db/drizzle/0010_drop_duplicate_audit.sql`,
`packages/orchestration/src/phase-outcome.ts`, and the `useDashboard` test all appear in
`main` and not in those tips. Merging them would duplicate work; deleting them is a separate
decision that needs the `archive/*` tags verified to contain the tips first. Recorded here
so the next reader does not repeat the survey.

**`docs.yml` builds the documentation site and never deploys it.** It runs
`actions/upload-pages-artifact` with no `deploy-pages` step, and the job's permissions are
`contents: read` — no `pages: write`, no `id-token: write`, and no `environment:`. So the
site is built and uploaded as an artifact on every push to `main` and never goes live.
Logged, not fixed here: it needs the Pages source confirmed in repository settings first,
and that is a decision rather than an edit.

## 2.1.0 — 2026-10-01

Five defects, three of them found by **running** something rather than reading it, and one
found by the test written to prove a fix.

**A worker that could not write a terminal run state.** `PostgresExecutionStore.completeJob`
took `phase`, `outcome` and `status` from a hand-written table while `apps/api` held the
derivation that makes `runs_phase_outcome_check` unreachable. Its fallthrough produced
`{phase: 'requeue', outcome: 'requeue'}` — a non-terminal phase carrying an outcome, which
PostgreSQL refuses. It survived because `main.ts` passes no handler, so the path is dormant
in production. `deriveRunState` now lives in `@lupin/orchestration` and both stores
derive from it.

**An API that accepted completions under an expired lease.** The store fenced on `leaseId`
and `fencingToken` but not `leaseExpiresAt`, and reaping is lazy — it runs inside
`claimJob`, not on a timer. Between a lease expiring and the next claim, the row still
advertised a valid lease with its original token.

**A dashboard query that carried one bind parameter per run in the database.** Both
dashboard endpoints called `listRuns()` unbounded and handed every run id to one `IN (...)`.
PostgreSQL's ceiling is 65 535 parameters, so it was a query that eventually stopped being
answerable. Now batched at 1 000, with a guard that throws if the chunking is ever removed.

**Six mechanisms in the semgrep rule set that read as exclusions and were not.** A positive
`pattern` where the comment said `pattern-not`; a `metavariable-regex` anchored on a quote
character semgrep does not bind for a template literal, so `no-shell-true` missed every
`execSync(`git checkout ${branch}`)` — the real injection vector — while firing on the
harmless literal form; three `pattern-not`s that reused the positive pattern's bindings and
could therefore never match; `paths` that left the worker and connectors unscanned; and one
rule that **could not be compiled at all**. Findings went from 543 across six rules to 22
across two, and `scripts/lib/semgrep-rules.test.mjs` now proves each rule still fires.

**The E2E suite could only be run once per database.** `claimJob` refuses a runner already
holding its slot count, and every e2e runner has one slot — so the drain loop consumed the
only slot with a claim it discarded and could never claim again. It now resets the durable
tables once per run, with a guard that refuses anything not obviously disposable.

Also: `status:10` point 3 had been claiming a durable-path spec existed since before this
release. It did not, and it does now — nine stages against real PostgreSQL, with its own
Playwright project. `main` gained branch protection with ten required checks. The coverage
ratchet, which had been failing on `main`, passes.

### 2.1.0 addendum — the product has one name

**The product has one name.** The project's earlier name has been removed from the
repository entirely — eight files across five kinds of record, and the distinctions
between them are why this is not one find-and-replace.

- The README no longer describes the repository as "a planned QA automation control
  plane" under another product's name. It describes what `2.0.0` shipped.
- The superseded draft PRD is **deleted**. It was exempted from the docs drift gate on
  the grounds that it was marked superseded in its own text; its own header said
  `Status: Draft`. A document that asserts a status its header denies is worth more
  than an unexempted one, so it went rather than got relabelled.
- `docs/migration/source-manifest.json`'s residue **paths** are relabelled; its git
  blob **hashes** are untouched. The hashes are the evidence that nothing was lost in
  the migration, and they survive a rename — renaming the hashes would have falsified
  the record.
- `RF-11` cited the deleted PRD, so it now cites one document and states the count it
  cites, so the count can be re-derived.
- `scripts/lib/product-name.test.mjs` makes the absence machine-checked, and also
  asserts that the drift gate does not exempt a document that no longer exists, that
  the README describes the shipped product, and that the manifest kept its hashes. A
  check that only grepped would pass on a repository that had deleted a forensic record
  to look clean.

## 2.0.0 — 2026-10-01

**Breaking: the install is open.** There is no login screen and no required API key.
A self-hosted, single-tenant product had an `AuthGuard` that redirected every
unauthenticated visit to a sign-in form, and an API key the API refused to serve
without — with nothing behind either. ADR-006 puts multi-tenant isolation out of
scope for v1.0.0 and `WORKSPACE_ID` is the only tenancy boundary the system has.

**The boundary is now the network.** Anything that can reach the API can read every
run, download every artifact and cancel runs. Bind the API to loopback, which is
already the default (`HOST=127.0.0.1`), and put a reverse proxy in front of it if it
must be reachable from anywhere else.

- Removed `AuthGuard`, `useAuth`, and the `/login` route. There is no second way back
  in and nothing to re-enable by accident.
- Removed the Logout button and the command palette's Sign Out action. A button that
  appeared to end a session on an install with no sessions would be worse than no
  button.
- `createAuthMiddleware` is no longer mounted. A credential that **is** presented is
  still accepted, so an existing script or CI job holding a stale key keeps working; a
  caller with none is served.
- `LUPIN_API_KEY` no longer fails a production start. `COOKIE_SECRET` still is
  required — sessions are still minted, and signing one with a published literal is a
  real defect even when nothing requires a session.
- **Still enforced, deliberately:** the reporter secret, the runner token, lease
  ownership, the tenancy filter on every workspace-scoped read, and the vault's AAD
  binding.

### The durable path, walked against a real database

Running the E2E lane against a real PostgreSQL rather than reading the code found
**seven** defects, six of them blockers. All seven are fixed and the lane went from
**2 of 19 passing to 19 of 19**.

- `pnpm db:migrate` failed on every invocation: `runMigrations` documented its
  parameter as defaulting to `DATABASE_URL` and did not implement the default, and the
  CLI entrypoint passes no argument.
- A clean database could not be bootstrapped — the migration journal was read before it
  was created, so `42P01`.
- The two files holding the E2E installation key disagreed, so **every** authenticated
  call in the suite answered 401.
- The required E2E job never applied the migration graph at all, and
  `pnpm install` does not build, so six jobs failed for want of a `dist`.
- The run listing served the **oldest** runs first, so a new run was on no page at all.
- A run written by the reporter had **no workspace**, so it was persisted and invisible
  to the dashboard.
- The reporter wrote `status` and never `phase`, so a finished run read as `queued` for
  ever.

### A failed test's reason is now recorded

Migration `0022` adds `error_code` and `error_message` to `tests`. All three write
paths — the reporter event, the reporter upload, and job completion — write them,
bounded to 8 KiB with the truncation recorded rather than silent. The reporter has
been sending `error: { code, message }` since the protocol began and the product
dropped it in all three, so a failed run recorded _that_ a test failed and not _why_.

### Gates that had never been observed green

Six `Unified CI` jobs were red through five consecutive commits, and none of them had
ever passed: four failures stacked on the scanner-install step alone, so `semgrep`,
the licence, duplication and complexity gates queued behind it had never run and
reported **1137 blocking findings** on their first execution. One rule was structurally
broken and is fixed; **543 remain across six rules, untriaged** (ledger `SEM-2`).

### Evidence

`pnpm status:10` reports the roadmap's twelve "definition of done" points as `pass`,
`fail` or `not_configured`. Eleven of the twelve are closed or honestly deferred; the
one outstanding is the named `durable-path.spec.ts` artefact, tracked as `E2E-3`.

Gates at this release: `lint`, `typecheck`, `format:check`, `complexity`,
`security:secrets`, `docs:check` and `findings:check` clean. `test:integration`
267/267, `@lupin/api` 1159/1159, `@lupin/unified-web` 242/242, `test:e2e` 19/19
against a real PostgreSQL.

### 2.0.0 addendum — the migration

- Added canonical shared contracts for reporting, realtime envelopes, orchestration, runner protocol, and installation sessions.
- Added reporting, producer-adapter, realtime, orchestration, automation-gateway, runner SDK, connector, artifact, vault, and migration-control boundaries.
- Added a forward PostgreSQL identity/outbox migration and coverage ratchet.
- Replaced the clean-checkout route boundary and centralized root governance commands.
- Removed obsolete readiness, roadmap, and migration documents from the active tree.

The migration remains local/sample-only. Production cutover, publication, credential rotation, source deletion, and destructive data migration are not authorized by the unification branch that performed it.
