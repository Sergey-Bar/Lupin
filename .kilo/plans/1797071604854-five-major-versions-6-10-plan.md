# Lupin 6.0 → 10.0 — five majors to a 10/10 QA OS and beyond

Status: implementation-ready roadmap. **6.0 is the near-term execution plan**; 7.0–10.0 are
sequenced majors, each with a measured exit gate. This plan supersedes the *numbering* of
`.kilo/plans/1796021458635-lupin-production-10-10-plan.md` (Plan C): its remaining work folds into
**6.0**, and its `7.0.0` tag becomes `6.0.0`. Plan C, the Lupin-7 plans and the QA OS plan remain the
history and the detail; §6 maps every open item to exactly one version here. Nothing is counted twice.

## 1. Decisions locked

1. **Numbering.** Root `package.json` is `5.2.0` today. The next five majors are **6.0.0, 7.0.0,
   8.0.0, 9.0.0, 10.0.0**.
2. **6.0 is the 10/10 gate.** It absorbs the remainder of Plan C (waves 4–7) and
   `.kilo/plans/1797010795274-qa-10-10-product-plan.md` (W0–W7). 7.0–10.0 do not start until 6.0's
   exit gate is recorded.
3. **"Everything" means sequenced, not dropped.** All four requested depth pillars are in scope:
   execution/analysis, manual QA/traceability, scale/team, AI/extensibility. Each is a major, not a
   bullet, and each carries improvements + validation + tests + deepening.
4. **Standing rules carry unchanged** from `AGENTS.md` and Plan C: red-first tests observed failing,
   no floor lowered, one authority per fact, every table workspace-scoped with a
   `docs/quality/tenancy-scope.json` row and an isolation test, every route guarded with a
   `docs/quality/authz-matrix.json` row, every write audited, `docs/openapi.json` regenerated, a
   capability-register row + CHANGELOG line + guide page per feature, and the design-system rules.
5. **Evidence then raise.** A gate moves to `pr-blocking` only in the same commit as the measurement
   that justifies it; `not_configured` is never a pass; a reference-install-only criterion is
   `blockedExternal` with an open ledger row.

## 2. Starting point (verified in the tree)

| Artefact | What it tells the plan |
| --- | --- |
| `docs/quality/baseline-2026-12-10.md` | Reference baseline at 5.2.0; the reds are ledger rows or `blockedExternal` |
| `docs/quality/program-reconciliation.md` | Plans A/B/C reconciled; open items map to Plan C waves |
| `.kilo/plans/1796021458635-lupin-production-10-10-plan.md` | Waves 0–3 done, 4 partial, 5–7 open |
| `.kilo/plans/1797010795274-qa-10-10-product-plan.md` | The product work W0–W7 (tool matrix, index, health, desk, evidence, dashboards, distribution) |
| `docs/quality/tool-matrix.md` | The declared support level of every tool (current vs target) |
| `docs/quality/scorecard.json` | The only 10/10 rubric; criteria, never results |
| `docs/migration/capability-register.md` | Capability status and support-level vocabulary |
| `docs/quality/findings-ledger.json` | The machine-checked defect record; every red links here |
| `packages/db/drizzle/0070_quality_desk.sql` + `packages/db/src/schema/quality-desk.ts` | The manual-QA schema the 8.0 UI/API will consume |

## 3. Version map (one screen)

| Version | Thesis | Main improvement | Validation (exit gate) | Tests | What deepens |
| --- | --- | --- | --- | --- | --- |
| **6.0** | Every promise is true and installable | Finish Plan C + QA OS W0–W7 | Scorecard `--strict`, capability evidence, release on reference install | Red-first per task; e2e, render, mutation, isolation | Evidence replaces claims |
| **7.0** | It runs the tools and explains why | Root-cause analysis, record/replay, remaining producers | Analysis precision on a seeded corpus; every `execute` row recorded | Golden corpora, property invariants, adapter parity | Analysis depth |
| **8.0** | Manual and automated evidence meet | Full Quality Desk, traceability, review workflow, imports | Traceability completeness gate; manual journey e2e | e2e lifecycle, import fixtures, history invariants | Process depth |
| **9.0** | Safe for a team at real volume | Multi-workspace, data lifecycle, DR, scale | Scale benchmark, isolation matrix, restore/soak | Load, chaos, migration rehearsal, isolation | Operational depth |
| **10.0** | A platform, with AI as assistant | Recipe/plugin ecosystem, public API, governed AI | Plugin conformance, AI evaluation, no unaudited action | Contract, eval regression, supply-chain | Extensibility + governance |

## 4. The five versions

### 6.0 — Production 10/10 (the gate)

**Thesis.** A person can install it, every capability claim is measured, and the product answers "is
it better?" without a single invented number.

**Improvements — fold in, do not re-do**
- **Tool matrix closure.** Close every row to the target level declared in `docs/quality/tool-matrix.md`:
  recipes, fixtures, a recorded run per `execute` row, adapter coverage for TRX/NUnit/xUnit/Go/BDD/
  Newman/Lighthouse/SARIF/JMeter/Gatling/Artillery/Locust/axe/Pa11y/Backstop.
- **Quality Index.** One pure model with six dimensions (Stability, Speed, Confidence, Security,
  Cleanliness, Delivery), named inputs with source/window/direction, `unknown` never 100, top drivers
  and a delta; daily snapshots; API, Home, dimension pages, CLI, digest.
- **Test Health and live debugging.** Health screen, smart tags with configurable thresholds,
  failure categories with remembered overrides, unique-error groups, consolidated timeline, live logs
  (closes `MNT-207`), ownership.
- **Quality Desk.** API and UI over the shipped `0070_quality_desk` schema: cases + history, suites,
  plans, execution, exploratory sessions, requirements traceability, manual↔automated links.
- **Evidence surfaces per discipline.** Visual review with baseline approval, accessibility, performance,
  security with fail-closed suppression, API quality, capability rows filled with recorded evidence.
- **Dashboards, alerts, sharing, AI surface.** Custom dashboards/widgets, alert rules and history,
  signed expiring no-login share links, persisted conversations, one active model profile per
  workspace, read-only MCP exposure.
- **Distribution.** `lupin tools pull`, `lupin run --offline`, clean-host transcripts (Windows + Linux),
  first-run project/tool selection.
- **Production hardening (Plan C 5.x + 7.x).** N-1 upgrade, backup/restore drill, SLOs and runbooks,
  image signing/CVE/SBOM, DR, observability, acceptance on the reference install.

**Ordered tasks.** W0 reconcile (done) → tool closures → Quality Index → Test Health + live logs →
Quality Desk API/UI → evidence surfaces → dashboards/AI/MCP → distribution → Plan C hardening → release.
Keep the dependency edges from Plan C §5.

**Validation / exit gate**
- `pnpm scorecard` is `--strict` with every criterion passing or `blockedExternal` naming an open ledger row.
- `pnpm capability:evidence --strict` green; no `mock`; every `missing` is a recorded decision.
- The matrix audit is strict; no tool sits below its declared target level; every `execute` row has a recording.
- `pnpm verify:release` green; tag `v6.0.0`; the release installs from its own artefact.
- On the reference install: install, N-1 upgrade, restore, 24h soak, persona e2e, rendering budgets, security.
- Ledger rows closed only on recorded evidence: `MNT-207`, `PERF-2`, `MNT-205`, `MNT-210`, `RUNTIME-1`, `DEP-5`; `DEP-4` remains open with its upstream blocker recorded.

**Tests.** Red-first per task; one adapter-parity test per new format; cross-workspace isolation per new
table; a rendering budget per new primary route; mutation floors only move up; property suites for the
index (`unknown` inputs, weight changes, no silent 100) and the pulse.

**Deepening.** The deepening here is honesty: breadth already declared becomes depth of proof. No new
product surface is opened in 6.0 beyond what Plan C and the QA plan already name.

**Deletions.** Remove every `mock`/`obsolete` row that has no recorded run; retire reporting-only gates
that cannot name a caught defect; delete dead state and stale branches (janitor, report-only unless approved).

---

### 7.0 — Execution and analysis depth ("everything runs, and Lupin explains why")

**Thesis.** Producing evidence was 6.0. 7.0 turns evidence into cause: why a run failed, what changed,
and whether it is flake, regression or environment.

**Improvements**
- **Root-cause surfaced.** Run detail renders the existing `analyseRun` and clustered failures; the
  correlations table gets a writer (closes the outstanding `C-6` writer); change attribution across
  commit/PR/dependency/environment; a classification override remembered by fingerprint.
- **Analysis quality is measured.** A seeded corpus of known failures; precision/recall targets for
  classification; an analysis scorecard criterion that fails on a regression. AI summaries stay
  optional, redacted, cited, and never authoritative.
- **Record / replay.** A deterministic fixture per recipe, a `lupin replay` command, and a flake
  reproduction loop that reruns a selection until a flip is observed or a cap is reached.
- **Execution depth.** Finish `execute` for the remaining declared tools; sharding and matrix jobs;
  queue fairness and backpressure; keep `mobile` a recorded `deferred` decision with an explicit 501.
- **Per-dimension "why it moved".** Each Quality Index dimension names its largest driver and the one
  action expected to move it, sourced from the same reader the index uses.

**Ordered tasks.** Surface analysis → writers for clusters/correlations → seeded corpus + scorecard
criterion → replay → remaining producers → sharding/fairness → index drivers.

**Validation / exit gate.** Analysis precision/recall at or above the recorded target; every `execute`
row in `docs/quality/tool-matrix.md` recorded; replay reproduces the recorded flaky fixtures; no analysis
number renders without provenance; `pnpm verify` green; tag `v7.0.0`.

**Tests.** Golden corpora for each analyzer, property invariants for clustering/dedup, mutation on the
analysis modules, adapter parity for every new producer, e2e from failure to cause.

**Deepening.** Depth is analysis, not more tools: 7.0 is explicitly barred from adding a tool the matrix
did not already declare.

---

### 8.0 — Manual QA, traceability, and collaborative review depth

**Thesis.** Manual and automated evidence meet on one case, and the process is auditable by a team.

**Improvements**
- **Quality Desk complete.** Case authoring with version diff, suites, plans, execution sessions,
  exploratory sessions, attachments through the existing artifact store, evidence review with audited
  baseline approval/rejection, requirement→case→result→run traceability with gaps and risk-based selection.
- **Imports and exports.** TestRail/Xray/QTest sync, requirement import from Jira/Azure DevOps/GitHub
  Issues, CSV/JUnit export; every import has a fixture in its native shape.
- **Collaboration.** Assignment, comments and mentions, notifications, approval workflow, saved views;
  every write audited; the audit trail is readable.
- **Manual accessibility.** WCAG-mapped manual checks feeding the accessibility evidence slice.
- **Roles.** Extend the existing `viewer`/`operator`/`admin` surface with explicit QA role grants and
  presentation only; do not introduce a parallel permission system (a real QA RBAC is a 9.0 decision).

**Ordered tasks.** Desk UI/API depth → traceability matrix + completeness gate → imports/exports →
collaboration and approvals → manual a11y → role grants.

**Validation / exit gate.** Traceability completeness gate (every requirement has a case or a recorded
gap); manual journey e2e; soft-delete keeps history; import fixtures pass; cross-workspace isolation on
every new table; `pnpm verify` green; tag `v8.0.0`.

**Tests.** End-to-end manual lifecycle, import fixture parity, property tests for history/version and
soft delete, tenancy isolation, audit assertions.

**Deepening.** Depth is process and collaboration over the shipped schema; 8.0 adds no new execution engine.

---

### 9.0 — Scale, multi-workspace, and operations depth

**Thesis.** Multi-workspace and real data volume become supported postures with proofs, not configuration.

**Improvements**
- **Multi-workspace / team.** Workspace switcher, membership and roles, per-workspace settings,
  retention and quota; a **generated isolation matrix** (every workspace-scoped route × one cross-workspace
  read and write) green against real PostgreSQL.
- **Data lifecycle.** Artifact quotas, retention and archival, summarise/partition old runs, backpressure,
  multi-runner fairness, queue-lag SLIs.
- **Reliability.** Automated N-1→N upgrade, rollback, DR/RPO/RTO drills, a 7-day soak, and fault
  injection (DB down, runner lost, disk full, clock skew).
- **Performance.** Query budgets and indexes for the new tables, a synthetic-data scale benchmark,
  rendering budgets for every primary route.
- **Observability.** Traces with correlation, a support bundle that excludes secrets and tenant data,
  SLO alerts with runbooks.

**Ordered tasks.** ADR recording the multi-workspace reversal (Plan C decision 1 is superseded here) →
membership/roles → isolation matrix → lifecycle/quota → reliability drills → scale benchmark → observability.

**Validation / exit gate.** Scale benchmark inside its SLOs; generated isolation matrix green; restore/DR
drill recorded; 7-day soak; every workspace-scoped table hard-boundary; `pnpm verify:release` green;
tag `v9.0.0`.

**Tests.** k6 load with synthetic data, property/fuzz on lifecycle, migration rehearsal, generated
isolation matrix, chaos/fault tests.

**Deepening.** Depth is scale and reliability. Multi-workspace is a deliberate reversal of an earlier
exclusion and is allowed only with the ADR and the generated matrix.

---

### 10.0 — The extensible, AI-era QA OS

**Thesis.** Others extend Lupin, and AI assists without becoming the source of truth.

**Improvements**
- **Recipe / plugin ecosystem.** A versioned recipe schema with a validation CLI, a signed catalog,
  third-party adapters, `lupin recipe add/verify`, OCI-backed distribution, and a conformance suite.
- **Public API and SDK.** Versioned contracts, events/webhooks, CLI/TUI parity, a documented deprecation policy.
- **Governed AI depth.** Multiple model profiles/providers with approval, cost/usage and redaction; an
  evaluation harness; agentic triage/remediation/test-generation **proposals** that never auto-apply and
  never change a gate; natural-language query over evidence with citations.
- **MCP depth.** Write tools only behind explicit opt-in, with audit and a documented refusal default.
- **Governance.** Every AI action audited with provenance; approvals recorded; evaluation regressions are gates.

**Ordered tasks.** Recipe schema + conformance → signed catalog + pull/verify → public API/events →
model profiles + evaluation harness → agentic proposals → governed MCP writes.

**Validation / exit gate.** Plugin conformance suite green; AI evaluation suite with golden sets;
no AI action without an audit row; security and supply-chain review of the plugin path; API versioning
tested; `pnpm verify:release` green; tag `v10.0.0`.

**Tests.** Plugin contract tests, evaluation-regression suite, mutation, plugin supply-chain checks,
e2e for the extension path.

**Deepening.** Depth is extensibility plus governance; explicitly not an unbounded plugin marketplace
and not autonomous change.

## 5. Cross-cutting release rules (every major)

- **One near-term plan.** 6.0 is the only execution plan until its exit gate; 7.0–10.0 are re-cut at
  6.0's close, using the evidence 6.0 produced.
- **Every feature ships whole:** catalog/register row, adapter, fixture, isolation profile, authz row,
  tenancy row + isolation test, OpenAPI, docs/guide page and glossary term, CHANGELOG line.
- **Versioning.** Bump root `package.json` and the workspace; regenerate `docs/openapi.json`; tag; attach
  SBOM, checksums and signed images; write upgrade notes and a rollback image reference.
- **Gate discipline.** A new gate names its tier, graduation condition and owner; retire two for every
  one added; `verify` stays inside its 20-step budget.
- **No floor lowered.** Coverage, mutation, complexity and rendering budgets only move up; a lowered
  floor fails the ratchet.
- **Reference-only criteria.** `blockedExternal` with an open ledger row; closing needs a recorded run,
  not more code.

## 6. Traceability — every open item maps to one version

| Version | Absorbs |
| --- | --- |
| 6.0 | Plan C waves 4–7; QA OS W0–W7; Plan A residual (129 complexity offenders, `MNT-205`, `PERF-2`); Plan B residual (runner in bundle, setup repo detection, state-matrix gate, DB-backed baseline); capability `mock`/`missing` closure |
| 7.0 | Root-cause/correlation writers (`C-6`), live analysis in the UI, record/replay, remaining `execute` producers, per-dimension drivers |
| 8.0 | Quality Desk API/UI/imports, traceability, evidence review, collaboration, manual accessibility, role grants |
| 9.0 | Plan C 5.4–5.6, DB-backed e2e/profiles baseline, multi-workspace ADR, isolation matrix, scale/DR/soak |
| 10.0 | QA OS W6 AI/MCP depth, recipe/plugin ecosystem, public API/SDK, governed agents |

## 7. Validation runbook (per major)

```sh
pnpm verify                 # the chain, every unit once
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

Database-backed and browser (on a throwaway loopback PostgreSQL + Playwright):

```sh
pnpm test:e2e
pnpm test:e2e:profiles
pnpm exec playwright test --project=layout-fit
pnpm test:render
```

Release and reference install:

```sh
pnpm verify:release
pnpm security:verify
pnpm mutation
pnpm oci:verify
# install → demo → ingest → execute → verdict → upgrade N-1 → restore → soak → persona e2e → render
```

Every `not_configured` is reported as `not_configured`, never as a pass.

## 8. Risks and answers

| Risk | Answer |
| --- | --- |
| 6.0 is too large (absorbs two plans) | It is the only execution plan until its gate; 7.0–10.0 are re-cut from its evidence, not started early |
| Plan/version drift returns | This plan owns the numbering; §6 maps every open item; stale plan numbers are corrected in `docs/quality/program-reconciliation.md` |
| Multi-workspace reverses a locked ADR | 9.0 requires a new ADR plus a generated isolation matrix before any team feature ships |
| Plugin path widens the supply chain | Signed catalog, digest pins, conformance suite, no arbitrary images |
| AI becomes an authority | Cited, redacted, audited proposals only; AI never changes a gate or a score |
| Reference hardware blocks a gate | `blockedExternal` with an open row; never a claimed pass |
| Gate fatigue and `--no-verify` | 6.0's subtraction and `verify:changed`; every gate names a caught defect |
| Scope creep into mobile/SaaS | `quality.mobile` stays deferred with a 501; SaaS/HA/marketplace stay out (§9) |

## 9. Out of scope (recorded, not forgotten)

Hosted SaaS and billing; Kubernetes/HA; a mobile device farm (mobile stays `deferred` with an explicit
501); a hosted plugin marketplace (10.0 ships a signed local/OCI catalog, not a service); autonomous
code changes by AI; a translated interface; real-time multi-user editing; arbitrary user-supplied
container images outside the signed catalog.

## 10. Decisions to confirm before each version starts

1. **6.0 absorbs all of QA OS W0–W7** (recommended) rather than pushing product work into 7.0. Rationale:
   the 10/10 gate is the whole program, and splitting it would delay the release indefinitely.
2. **7.0 adds no new tools** (recommended): it deepens analysis only. New tools need a matrix change and a
   recorded decision, which belongs to a version that names it.
3. **Multi-workspace lands in 9.0, behind an ADR and a generated isolation matrix** (recommended), not
   before.
4. **AI proposals, never autonomous changes, through 10.0** (recommended).
5. **Mobile stays deferred across all five** (recommended).

If a decision changes, change it before that version's first task and update the affected exit gate;
after the first task, it is locked for the version.
