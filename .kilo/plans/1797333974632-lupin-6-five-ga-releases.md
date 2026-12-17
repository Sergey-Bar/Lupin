# Lupin 6.x — five GA releases (6.0 → 6.4)

Status: implementation-ready programme plan. Supersedes the **numbering** of
`.kilo/plans/1797071604854-five-major-versions-6-10-plan.md` for this release line. The five majors
are re-cut as the five GA releases of 6.x: 6.0 trust, 6.1 evidence, 6.2 intelligence, 6.3 reach,
6.4 parity and scale. The old 7.0 analysis and 8.0 collaboration/manual-depth themes fold into
6.2–6.4; the old 9.0/10.0 scale and extensibility postures move beyond 6.4 (§10). There is no 7.0
release inside this programme.

## 1. Decisions locked

1. **Five GAs inside the next GA.** The next major is **6.0.0**; the five general-availability
   releases are **6.0.0, 6.1.0, 6.2.0, 6.3.0, 6.4.0**. Each is tagged, installable from its own
   artefact, documented and gated. They are not five patch tags.
2. **6.0 is hardening only.** No Q/D/P/X feature starts until H is green. 6.0 ships the QA OS work
   already merged since 5.2.0 plus the trust work below; it opens no new product surface.
3. **One authority per release.** 6.0 owns H and R; 6.1 owns evidence (Q1/Q2/X4/D1–D3); 6.2 owns
   governed intelligence (Q3/Q4/X5/X7 + analysis); 6.3 owns reach (P1–P5/X2/X8/X9/Q5/D4–D5);
   6.4 owns parity, scale and release truth (X1/X3/X6/Q6/H6/R1–R5).
4. **The old 7.0/8.0 themes fold in, the old 9.0/10.0 postures do not.** Analysis depth lands in
   6.2; manual collaboration and imports land in 6.3/6.4; multi-workspace at real volume and the
   plugin/public-API ecosystem need ADRs and are re-cut after 6.4 (§10).
5. **Every GA keeps the standing rules.** Red-first tests, no floor lowered, one authority,
   workspace-scoping + isolation test, authz row, audit, OpenAPI, capability row, guide,
   CHANGELOG, coverage/mutation above floor, design-system rules.
6. **Dependency PRs are handled in 6.0, never force-merged.** A PR is rebased, its failure is
   reproduced locally, then merged or replaced. A stale green result is not evidence.
7. **`blockedExternal` is never a pass.** Each carries an owner, the exact reference command and a
   removal condition naming a thing that could happen.
8. **Market order is deliberate.** Trust before evidence, evidence before AI, AI before mobile,
   mobile before enterprise parity. Each release must make the previous one easier to sell.
9. **Positioning is the independent, local-first verification and evidence plane.** Lupin does not
   compete on autonomous test generation, a device cloud, or a marketplace. It ingests any tool's
   or agent's results, proves what was actually verified, and gates on evidence that can be exported
   and verified offline. §14 is the competitor benchmark and the additions this positioning forces.
10. **Core stays MIT and complete.** Paid value is support, migration, training and compliance
    attestation, not holding evidence or AI hostage. No per-seat, per-snapshot or per-run meter in
    the core.

## 2. Current state (verified)

| Fact | Reading |
| --- | --- |
| Root version | `5.2.0`; `docs/CHANGELOG.md` has an Unreleased section that becomes 6.0.0 |
| Main | `ac008033`; PR #233 (H1/H2) and #234 (E2E ports) merged; Unified CI was still finishing |
| H status | H1/H2 done; `E2E-5` and `E2E-6` fixed; baseline in `docs/quality/baseline-2026-12-15.md` |
| Mutation | shared-contracts 89.69 against 93.54 (`MNT-210`); baseline in `docs/quality/mutation-baseline.json` |
| Scorecard | frontend 8.0, failing the complexity criterion (ledger `Q-1`); other five areas 10.0 |
| Runtime | Product E2E 35–50 min; `test:integration` 57m28s locally; site-doctor rebuilds per check |
| Open PRs | #231 Hono 5 green; #230 fails lint (unused React imports in tests); #227 fails the ZAP manifest version; #229/#228/#226 green but stale; #231 must land first |
| Dead state | the old `.omo`/`.sisyphus` directories are gone, but `AGENTS.md` still describes them |

## 3. The five GA releases

| GA | Thesis | Ships | GA exit (all must hold) |
| --- | --- | --- | --- |
| **6.0.0 Trusted Core** | Every promise is true, every gate is green, install from the artefact | H3, H4, H5, H6, R3, R5; open-PR triage; review/hygiene/housekeeping | `mutation:ratchet` green; deps policy clean; E2E <50 min; integration <15 min; strict scorecard/capability/tools with only recorded `blockedExternal` and the one `mock` that 6.2 closes; 6.0.0 tag, SBOM, checksums, signed images |
| **6.1.0 Evidence You Can Show** | A reviewer can approve visual evidence and a stakeholder can open a safe link | Q1 visual review, Q2 share links, X4 proof bundle, D1–D3 | visual approve/reject audit; share expiry/redaction; offline proof verify; axe/no-scroll/render; the release's capability rows real; 6.1.0 tag |
| **6.2.0 Intelligence With Guardrails** | Lupin explains why, and AI helps without becoming authority | Q3 model profiles, Q4 conversations UI, X5 Ask Lupin, X7 flake loop/proposals, analysis depth | unapproved model cannot be selected; conversation survives reload; every answer cited; proposals never auto-apply; evaluation corpus; no `mock`; 6.2.0 tag |
| **6.3.0 Everywhere** | QA leaves the desk: install, offline, push, approve, find, comment | P1–P5 PWA/approvals, X2 trace viewer, X8 collaboration, X9 search, Q5 dashboard YAML/templates, D4–D5 | install/offline/refused-write/push/deep-link/step-up; trace auth; bounded search; audited comments; mobile screenshots; 6.3.0 tag |
| **6.4.0 Parity, Scale, Release Truth** | Replace the incumbent and prove it at volume | Q6 first run, X1 impact, X3 imports/exports, X6 gate-as-code, H6 scale proof, R1/R2/R4/R5 | import fixtures; impact precision; gate-as-code check; Windows+Linux transcript; N-1/restore/soak/IdP recorded; 6.4.0 tag and install from artefact |

## 4. Gate-to-release map (nothing counted twice)

| Gate | 6.0 | 6.1 | 6.2 | 6.3 | 6.4 |
| --- | --- | --- | --- | --- | --- |
| H | H3–H6 | keep green | keep green | keep green | keep green |
| Q | — | Q1, Q2 | Q3, Q4 | Q5 | Q6, Q7 per PR |
| D | — | D1, D2, D3 | D4 (Runs/Tests) | D4 (rest), D5 | D6 final |
| P | — | — | — | P1–P5 | PWA install/offline/push acceptance |
| X | — | X4 | X5, X7 | X2, X8, X9 | X1, X3, X6 |
| R | R3, R5 (blocked rows allowed) | R3, R4, R5 | R3, R4, R5 | R3, R4, R5 | R1, R2, R3, R4, R5 |

## 4.1 Market bets the five releases must carry

These are the additions that make the combination hard to copy. Most reuse readers and stores that
already exist; none is a new product surface beyond the GA that names it. The benchmark behind them
is §14.

| ID | Bet | GA | Why it wins | Measurable exit |
| --- | --- | --- | --- | --- |
| M1 | **Release Evidence Report** — one printable, signed answer: verdict, gate reasons, dimensions, effectiveness, change risk, eval regressions, artifacts, provenance and proof hash | 6.1 | competitors show dashboards; none signs the release answer | one report renders from real stores; every number links to its source; the hash verifies offline |
| M2 | **Test Effectiveness** as a first-class score, not coverage: mutation kill rate, diff coverage, flake cost, test hygiene, redundant-test candidates | 6.1 surface, 6.4 gate | the market is moving from coverage to effectiveness; Lupin already ingests Stryker and scans hygiene | every release page shows it; a policy can gate on it; no number is shown without a source |
| M3 | **Evidence Graph** from requirement → case → result → run → commit → artifact → verdict → proof, queryable and exportable | 6.1 basic, 6.4 full | TestRail has cases, CI tools have runs, nobody joins the whole chain with provenance | completeness query answers "what is unproven"; export is part of the open schema |
| M4 | **Failure Cause Explorer**: unique errors, clusters, flake-vs-regression, commit/dependency attribution, owner | 6.2 | Currents has error groups; Lupin adds manual traceability and release evidence | top causes and impact on one screen; a seeded corpus classifies correctly |
| M5 | **Agent Verification Gateway**: accept any agent's Playwright/JUnit/CTRF run, verify determinism/evidence/effectiveness, never generate or auto-apply | 6.2 ingest, 6.4 public | QA Wolf/mabl/Momentic generate and run; Lupin is the vendor-neutral check on their output | three formats ingest; a run without evidence is refused; no test is written by Lupin |
| M6 | **Evidence Portal**: signed, expiring, read-only share of one report/dashboard with redaction and audit | 6.1 | compliance and stakeholder review without a seat | expiry, revocation, redaction, audit, no-login view |
| M7 | **Migration Concierge**: TestRail, Xray, QTest and Zephyr imports with a mapping report, rollback and full export | 6.4 | switching cost is the incumbent's best defence | golden fixtures import; every dropped field is named; export round-trips |
| M8 | **Open Evidence Schema**: versioned JSON for evidence and proof, `lupin export`, offline `lupin proof verify` | 6.1 definition, 6.4 complete | no vendor lock-in; evidence survives Lupin | schema compatibility tests; verify without a server |
| M9 | **Air-gap distribution**: signed offline install bundle, no outbound calls by default, local model path | 6.0 bundle, 6.4 tools | the only credible self-hosted + on-prem AI story | install and first verdict with the network disabled; egress test listens |
| M10 | **AI Quality Console**: surface the existing eval runs, eval-regression gate, runtime/cost and model approval for AI-written code and agents | 6.2 | 79% are restricted from public AI APIs but most still use them; governance is the gap | eval regression visible; model choice and cost audited; no prompt leaves without consent |
| M11 | **Public benchmark harness**: reproducible install, first-verdict, flake, impact and effectiveness runs with published method | 6.4 | competitors publish claims; Lupin publishes the method and the numbers | harness runs on a clean host; numbers and dates in the release notes |
| M12 | **TCO and no-per-seat model**: published calculator against per-user, per-snapshot and per-run pricing | 6.4 | the category taxes seats, snapshots and runs; Lupin removes the meter | calculator shows assumptions and self-host footprint; no hidden line |

## 5. 6.0 execution — in this order

### 5.1 H3 — close the code-only findings (first PR, small)

- **MNT-210.** Run `pnpm --filter @lupin/shared-contracts mutation`; read the fresh
  `packages/shared-contracts/reports/mutation/mutation.json`, not the 2026-11-04 report. Group
  surviving mutants by file, add tests that assert the mutated behaviour, and re-run
  `pnpm mutation:ratchet` at or above **93.54**. Never lower the floor. Close the row only with the
  fresh report path and the ratchet output. New QA schemas (conversations, quality index, quality
  desk, dashboards, alerts) were added after the recorded report, so expect new survivors; add
  table-driven tests for them rather than chasing a perfect score.
- **MNT-205.** Add API and worker mutation to the **nightly** lane: extend `scripts/mutation.mjs`,
  add `scripts/gate-tooling.json` rows with tier `nightly`, add job timeouts, record a measured
  floor in `docs/quality/mutation-baseline.json`. If one API run exceeds the nightly budget, split
  `apps/api` by directory into two jobs with one baseline; do not gate PRs on it until a floor is
  recorded.
- **MNT-207 / MNT-211.** `pnpm findings:check` proves the paths exist; keep both closed and cite
  the evidence in the PR body. No code.
- **`blockedExternal` rows.** Convert `PERF-2` (Home render ceiling), the 24 h soak, the N-1
  upgrade, the restore drill and one real OIDC/SAML/SCIM provider into rows naming the reference
  command and removal condition: `pnpm render:baseline` with Home included, the soak runner, the
  compose upgrade rehearsal, the restore drill, and a recorded provider flow. Anything not run is
  `not_configured`, never a pass.
- Update `docs/quality/program-reconciliation.md` with the 6.0–6.4 task IDs.

### 5.2 H4 — dependencies, warnings and CI runtime

Handle the open PRs in this order; rebase each on `main` first and reproduce its failure locally:

| PR | Current state | Action |
| --- | --- | --- |
| #231 Hono 5 | green on an older tree | rebase; run `pnpm --filter @lupin/api exec vitest run` alone; fix Hono 5 breaking changes; regenerate OpenAPI; merge **first** |
| #230 npm group (28) | Quality gates fails; ESLint flags unused `React` imports in test files | land the hygiene PR below first, then rebase; if any package still fails, split the group into runtime/tooling/UI PRs and close the group |
| #229 actions | green, stale | verify every action stays pinned per policy; rebase; merge |
| #228 nginx digest | green, stale | verify digest and `compose:config`; rebase; merge |
| #227 docker group | Local integration fails: ZAP manifest says 2.17.0, its Dockerfile pulls 2.17.1 | make the manifest and Dockerfile one version authority; rebase; merge |
| #226 compose group | green, stale | rebase and re-run; merge |

After the six: close any group that cannot be reproduced after a rebase, open it as focused PRs by
ecosystem, and narrow the Dependabot groups so a major (Hono 5) never shares a PR with a tooling
bump. A green result on an old base is not evidence; rebase and reproduce first.

Then:

- **Node 26** across all six authorities (`engines.node`, `.nvmrc`, every `infra/**/Dockerfile`,
  `NODE_VERSION` in workflows) and the setup docs. Run `pnpm verify` and `pnpm smoke:local` against
  a real compose stack; record the run and close `RUNTIME-1`.
- **Postgres 18** only after the RF-5 rehearsal against 18; otherwise `DEP-5` stays
  `blockedExternal`. **TypeScript 7** stays open with the typescript-eslint peer blocker recorded.
- **Product E2E runtime.** Split the single job by Playwright project — `product`, `accessibility`,
  `layout-fit`, `vertical-slice` — each with its own throwaway PostgreSQL and server. Target: the
  longest job under 25 minutes, total wall under 50. Record before/after. Do not change which
  checks are required.
- **`test:integration`.** Make `site-doctor` build one drift environment per process and reuse it
  across its checks; pass the root through one variable. Split the `scripts/lib` suite into two
  `node --test` invocations if needed, and cache the repeated contract-tree walk. Cap the local
  suite at 15 minutes and record the measurement.
- `pnpm deps:policy` clean.

### 5.3 H5 — review, hygiene, housekeeping

- Independent `code-reviewer` pass over the PR #232 diff and the high-risk services
  (`quality-desk.ts`, `projects.ts`, `chat.ts`, `conversation-service.ts`, `mcp/tools.ts`,
  `indexFiles`). Every confirmed defect becomes a ledger row and gets a red-first test. CodeRabbit
  currently reports `skipping`; record that and rely on the independent pass and CodeQL.
- Full-tree review sweep, not only the QA diff: apply the review categories to every package in
  risk order (API routes/services, runner/worker, auth/vault, connectors, reporter adapters, web
  hooks). Record every confirmed finding in the ledger; fix Blocker/Critical in 6.0, fix or own
  Major debt, and batch Nits. The sweep changes behaviour only through red-first tests.
- Full code-hygiene pass in commits that change no behaviour: duplicate helpers, exports nothing
  imports, unused imports, stale comments, orphan docs, encoding, generated-file drift. Measure
  with the duplication and complexity gates; the counts only move down.
- Triage open CodeQL alerts; fix or ledger each.
- Refactor the functions above the cognitive-complexity ceiling instead of raising the baseline;
  `status-ten.mjs` is the first target. The recorded complexity count only moves down.
- Extend the encoding test to refuse the known mojibake sequences (U+00E2 U+20AC, U+00C3,
  U+00C2, replacement characters, BOM), then fix every occurrence the stronger test finds.
- Remove exports nothing imports, stale comments and stale plan claims.
- Housekeeping: delete root `e2e.log`, `render1-3.log`, `pg-local.tmp.ps1` and other temporary
  scripts; run `pnpm janitor` in report mode, then `--apply`; audit `.agents`, `.worktrees`,
  `.shots`, `dist`, `var`, `test-results`; archive or remove `semantic-review/2026-10-26-...md`;
  correct `AGENTS.md` (the dead-state paragraph, the missing `.kilo/command` note, stale counts)
  and the plan numbering.
- Keep the component-size ratchet; no new exception.

### 5.4 H6 — performance and resilience evidence

- API: index and query-budget the new readers (conversations, dashboards, alert events, quality
  snapshots); prove no unbounded `inArray`/N+1; add the index migrations the plans prove missing.
  Keep k6 thresholds; run them on the reference install or record `blockedExternal`.
- Web: bundle budget and render ceilings for Home, Tests Health, Cases, Plans and the Quality
  Index; keep SSE and live-log batches bounded. Home's ceiling closes `PERF-2` on the reference.
- DB: measure the new migrations on PGlite and PostgreSQL; every new table keeps a
  workspace-leading index.
- Worker/runner: record queue/lease latency and the existing retry/backoff behaviour; no soak
  claim without the reference run.
- Every improvement names the measured before/after in its PR.

### 5.5 R3/R5 — release 6.0.0

Strict `scorecard`, `capability:evidence`, `tools:audit`; no unverified `real` row; the one
remaining `mock` (conversations) is named with its 6.2 task. Bump root and workspace to `6.0.0`,
move the Unreleased notes into `docs/CHANGELOG.md`, regenerate OpenAPI, publish SBOM, checksums and
signed images, record the rollback image, and install from the release artefact. Reference criteria
that cannot run stay `blockedExternal`; they are named in the release notes.

**M9 in this release:** ship a signed offline install bundle (image digests, SBOM, checksums, no
outbound calls) and an egress test that proves the default install makes none. This is the
distribution proof the air-gap buyer asks for before any feature conversation.

## 6. 6.1 — Evidence You Can Show

- **Q1 visual review:** ingest Playwright snapshot/diff artifacts keyed by project, branch and test
  identity; side-by-side baseline/actual/diff; approve or reject with a reason; approval writes the
  audit row and updates the baseline. Empty/error/loading states render inside the page frame; a
  missing artifact is an empty state. Tests: identity collision, cross-workspace 404, idempotent
  approval.
- **Q2 share links:** expiring, revocable, read-only token for one dashboard or report; no login;
  sensitive fields stripped; every create/revoke/open audited; reuse the existing signing/vault
  utilities. Tests: expiry, revoked, wrong workspace, redaction, audit.
- **X4 proof bundle:** Ed25519-signed, expiring, print-safe HTML with offline verification and a
  `lupin proof` command. Tests: tamper, expiry, wrong key, offline verify.
- **M1/M2 Release Evidence Report:** one signed page built from the existing gate, Quality Index,
  change-risk and test-effectiveness readers. Test Effectiveness becomes a first-class section
  (mutation, diff coverage, flake cost, hygiene, redundant-test candidates), and every number links
  to its source. No new metric is computed for the page.
- **M3 basic:** answer "requirement → case → result → run → commit" for one release and show what
  is unproven; the full graph and export are 6.4.
- **M6/M8:** the share token and the proof use one signed envelope, and the evidence export is a
  versioned schema, so a reader can verify without Lupin. Tests: schema compatibility, offline
  verify, redaction.
- **D1–D3:** reconcile the v3 assertions, generate the screen inventory, add the v5 tokens and
  shell primitives, move the shell/palette/copilot/dialogs/menus/toasts, then Home on the Quality
  Index, the dimension page, setup/sign-in and the install card. Validate with axe, no-scroll,
  depth 1, render budget and screenshots.
- **Market:** audit-ready evidence and visual regression are the paid categories; the local-first
  proof is the differentiator. **Exit:** capability rows real, guide pages, 6.1.0 tag.

## 7. 6.2 — Intelligence With Guardrails

- **Q3 model profiles:** use the dormant `model_config`; several profiles per workspace, one
  active, approval before selection; one active-profile reader shared by gateway and UI. Tests:
  unapproved cannot be selected, cross-workspace isolation, approval audit.
- **Q4 conversations UI:** restore history, messages and tool runs in the copilot panel from the
  merged API; survive reload; audited delete; no new store. Update the capability row to `real`
  only when the UI acceptance passes.
- **X5 Ask Lupin:** read-only, cited, audited, rate-limited; refuses an uncited number.
- **X7 flake reproduction and test-generation proposals:** rerun a selection until a flip or a cap;
  proposals never auto-apply and never change a gate.
- **Analysis depth (old 7.0):** surface the existing run analysis and clusters, add writers for
  clusters/correlations, a seeded corpus with precision/recall targets, and per-dimension "why it
  moved".
- **M4 Failure Cause Explorer:** unique errors and clusters, flake-versus-regression, commit and
  dependency attribution, and an owner, over the analysis readers. It is the answer to "why is red
  red", not another dashboard.
- **M5 Agent Verification Gateway (ingest):** accept a Playwright, JUnit or CTRF run produced by any
  agent, verify determinism, evidence and effectiveness, and record the result. Lupin writes no
  test and applies no proposal; the public read/write-minimal ingest is 6.4.
- **M10 AI Quality Console:** surface the existing eval runs, eval-regression gate, runtime/cost and
  model approval for AI-written code and agents. The policy decides whether prompts are stored;
  nothing leaves the install without consent.
- **D4:** Runs/Tests/Health/Settings surfaces for these screens.
- **Market:** AI QA has moved from autopilot to guardrails; flaky cost is the budget line.
  **Exit:** no `mock`, evaluation corpus, 6.2.0 tag.

## 8. 6.3 — Everywhere

- **P1–P5:** service worker/precache/network-first GETs/offline/update prompt/clear on logout;
  standalone shell, safe areas, bottom tabs, install prompt, maskable icons, per-theme colour; Web
  Push with sealed auth, quiet hours, content-free payloads, deep links and `not_configured`
  without keys; `/dashboard/approvals` with reason, operator floor, step-up, audit and optimistic
  rollback; install/offline/refused-write/push/deep-link/step-up/axe/safe-area tests.
- **X2** in-app Playwright trace viewer (static asset, digest, lazy iframe, auth).
- **X8** minimal collaboration: comments, mentions, assignment, audited.
- **X9** global search: one reader, bounded, workspace-scoped, palette results.
- **Q5** dashboard YAML import/export, validated by one schema, plus a template gallery and
  tenant-safe cloning.
- **D4/D5:** remaining screens and the v5 site; RTL and locale mechanism. The 20-language copy is a
  content programme, not a 6.x gate; English remains the product interface.
- **Market:** remote/hybrid approval and collaboration without a native app. **Exit:** 6.3.0 tag.

## 9. 6.4 — Parity, Scale, Release Truth

- **X1** coverage-aware test impact: `coverage_map`, `GET /projects/:id/impact`, CLI and UI.
- **X3** import/export pack: TestRail, Xray, QTest, Jira/ADO/GitHub requirements, with native-shape
  fixtures and round-trip tests.
- **X6** gate-as-code: `lupin.config.json`, CLI, GitHub check, signed policy; no UI-only cut.
- **Q6** first run: setup selects projects and tools; a fixture repo produces one artifact and one
  snapshot; clean-host transcripts true on Windows and Linux.
- **H6 at scale:** query budgets, synthetic-data benchmark, queue/lease SLIs, DR/restore/upgrade
  drills, 24 h soak and one real identity provider. Recorded, never claimed.
- **M2 as a gate:** a project policy may require a Test Effectiveness floor (mutation, diff
  coverage, flake cost, hygiene) beside its coverage; the scorecard and release verdict read it.
- **M3 full:** the evidence graph answers completeness and exports with the proof, so a reader can
  audit "what was not proven" without the UI.
- **M5 public:** a versioned, read-only ingest + webhook contract for agent runs, with an artifact
  digest and no write-back into a repository. This is the extension point that replaces a
  marketplace for 6.x.
- **M7 Migration Concierge, M11 benchmark and M12 TCO:** golden import fixtures for the incumbents,
  a mapping report that names every dropped field, a public harness that records install,
  first-verdict, flake, impact and effectiveness numbers with the method beside them, and the TCO
  calculator with its assumptions and measured self-host footprint.
- **R1/R2/R4/R5:** distribution transcripts, reference acceptance (install, demo, ingest, execute,
  verdict, N-1, restore, soak, persona e2e, render, security, PWA, IdP), complete docs and
  screenshots, 6.4.0 release.
- **Market:** migration from incumbents, CI cost reduction, policy-as-code, enterprise identity and
  operational proof. **Exit:** 6.4.0 tag; every remaining row closed or `blockedExternal` with a
  named owner and command.

## 10. Deferred beyond 6.4 (recorded, not forgotten)

| Item | Why not in 6.x | What unblocks it |
| --- | --- | --- |
| Multi-workspace at real volume (membership, roles, quotas, generated isolation matrix) | Reverses a locked single-workspace posture and needs a new ADR | 6.5/7.0 ADR + generated matrix |
| Autonomous test generation and self-healing as a Lupin product | We would compete with the agents whose output we verify, and lose the independent-verification position | A separately governed product line with a conflict-of-interest policy |
| Plugin/recipe marketplace, public API/SDK, governed MCP writes | Supply-chain and versioning review; not a 6.x gap | 7.0 conformance suite + signed catalog |
| Hosted SaaS/billing, Kubernetes/HA, device farm/native app | Recorded out of scope by the product plan | A product decision, not a task |
| Full 20-language site copy | Content programme with no measured demand; RTL ships | Demand evidence and translation ownership |
| Autonomous AI changes | AI stays advisory, cited, audited | A later governance decision |

## 11. Cross-release rules

- Every PR ends with `pnpm lint`, `pnpm typecheck`, focused tests, `pnpm coverage:ratchet`, and the
  relevant e2e/render gate. API tests run alone: clear `apps/api/coverage`, then
  `pnpm turbo run test --filter=@lupin/api --concurrency=1`.
- Every feature ships whole: contract, route + authz row, tenancy row + isolation test, audit,
  loading/empty/error states, e2e, guide, capability row, OpenAPI, CHANGELOG, coverage.
- Every new gate names its tier and owner; every added gate retires or simplifies another; `verify`
  stays within its step budget.
- No coverage, mutation, complexity or render floor is lowered. A floor moves only with a recorded
  measurement.
- A release is tagged only when the strict gates are green or every exception is an open
  `blockedExternal` row named in the notes.
- Every capability has a CLI or CI path; a feature that only exists in the server UI is not a
  6.x capability.
- Every evidence surface is exportable in the open schema and verifiable offline; a screen that
  cannot be exported is a lock-in.
- A market or benchmark claim names its evidence and date; a competitor's claim is labelled as
  theirs and is never repeated as our measurement.

## 12. Risks and answers

| Risk | Answer |
| --- | --- |
| H3 mutation exposes more survivors than expected after the QA schemas | Add table-driven tests; the floor does not move; timebox each file, ledger anything not closed |
| Hono 5 changes more than the green PR covered | Rebase and run the API suite alone before merge; if a behaviour break is real, fix it in the PR rather than pinning two Hono versions |
| The 28-update group hides a second breaking change | Land the unused-React-import hygiene first; split the group by concern; close a group that cannot be reproduced |
| E2E sharding hides ordering-dependent flakes | Run the split three times before deleting the old job; keep the same required checks |
| Node 26 breaks a removed builtin | Grep `node:` usage, run `verify` and compose smoke, record the run |
| Design v5 and PWA collide in 6.3 | 6.1 lands the tokens/shell; 6.3 only consumes them; D6 validates each batch |
| Five GAs become five half-products | Each GA has a themed, sellable exit and can be installed on its own; 6.0 deliberately sells trust, not surface |
| A release slips waiting on reference hardware | `blockedExternal` with owner, command and removal condition; never a claimed pass |

## 13. First slice (exact order)

1. **6.0-a H3** — MNT-210 fresh mutation + tests; MNT-205 mutation lane; blocked rows; reconciliation.
2. **6.0-b H4 dependencies** — #231, unused-React-import hygiene, #230, #229, #228, #227, #226,
   Node 26, Postgres 18 after the RF-5 rehearsal (otherwise `DEP-5` stays blocked), TypeScript 7
   recorded as open.
3. **6.0-c H4 runtime** — E2E split, site-doctor reuse, integration cap; before/after recorded.
4. **6.0-d H5 review/hygiene/housekeeping** — independent review, complexity, encoding, janitor,
   stale docs, dead exports.
5. **6.0-e H6** — query/index/render budgets, migration timing, queue/lease evidence.
6. **6.0-f release** — strict gates, `6.0.0`, SBOM/checksums/signed images, signed offline bundle
   and egress test (M9), install from artefact.
7. **6.1** — Q1, Q2, X4, D1–D3.
8. **6.2** — Q3, Q4, X5, X7, analysis, D4.
9. **6.3** — P1–P5, X2, X8, X9, Q5, D4/D5.
10. **6.4** — X1, X3, X6, Q6, scale/DR/soak, R1/R2/R4/R5, `6.4.0`.

No material product decision is open for 6.0. A locked decision changes only in writing before the
release it affects starts.

## 14. Market strategy, competitor benchmark and the 10/10 bar

Public documentation checked 15–16 December 2026. Prices and plans change; treat the matrix as a
starting point to verify before any external copy. Vendor claims are labelled as such and are not
repeated as our measurements.

### 14.1 Positioning

**The independent, local-first verification and evidence plane for AI-era software delivery.**
Lupin does not write or own your tests, and it does not send your evidence to a vendor cloud. It
ingests what any tool or agent produced, proves what was actually verified, and produces a release
answer that can be exported and verified offline.

Buyers, in order of fit:

1. **Platform/DevOps leads** with a Playwright or JUnit suite, rising CI cost and flaky-test pain.
   They want self-hosted, no per-seat, a CLI that works before a server exists, and impact selection
   they can explain to their team.
2. **QA leads in regulated or air-gapped organisations** moving from TestRail, Xray or Qase. They
   need manual and automated traceability in one place, audit, SSO, and evidence they can hand to an
   auditor without a vendor portal.
3. **Engineering leaders adopting coding agents.** They need the agent's output independently
   verified, a local model path, and a record of what the agent changed and what proved it. They do
   not want another autonomous test generator.

Not a fit: a team that wants Lupin to author and maintain its whole suite, a device farm, a public
SaaS, or a Kubernetes operator. Those are recorded as out of scope in §10.

### 14.2 Competitor benchmark

Legend: **●** documented capability; **◐** partial, paid tier, or narrowly scoped; **○** not
documented for that product. "On-prem AI" means the AI path can run without sending test data to the
vendor. The Lupin column is the **6.4 target**, not today's state.

| Product | Self-host / air-gap | Manual + auto TMS | Flake / error analytics | Impact selection | Visual review | On-prem AI | Signed proof | PWA approvals | Price model |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TestRail (Sembi IQ) | ● Server | ● | ◐ | ◐ | ○ | ○ | ○ | ○ | per user |
| Xray / Zephyr | ● Data Center | ● | ◐ | ◐ | ○ | ○ | ○ | ○ | per Jira user |
| Qase | ○ | ● | ◐ | ◐ | ○ | ○ | ○ | ○ | per user + AI credits |
| ReportPortal 26.1 | ● (heavy stack) | ◐ beta | ● ML | ○ | ○ | ◐ analysis, LLM not documented | ○ | ○ | Apache + premium |
| Allure TestOps | ● commercial | ● | ● stability | ○ | ○ | ◐ MCP, LLM not documented | ○ | ○ | per user |
| Currents / Trunk / BuildPulse | ○ | ○ | ● | ◐ | ○ | ○ | ○ | ○ | per run / repo |
| Datadog / CloudBees Smart Tests | ○ | ○ | ● | ● | ○ | ○ | ○ | ○ | usage |
| Chromatic / Percy / Applitools | ◐ Applitools on-prem | ○ | ○ | ○ | ● | ◐ | ○ | ○ | per snapshot |
| mabl / QA Wolf / Momentic | ○ (private link only) | ◐ sync | ● / ◐ | ◐ | ◐ mabl | ○ | ◐ mabl audit | ○ | per run / quote |
| **Lupin 6.4 target** | **●** | **●** | **●** | **●** | **●** | **●** | **●** | **●** | **MIT + support** |

What the matrix says:

- **Self-hosting is not empty space, but the current occupants are heavy or commercial.** ReportPortal
  is Apache-2.0 with a test-management beta, but its documented stack is roughly ten containers and
  a 6 GB minimum, and SSO moves to its paid tier. Allure TestOps is commercial per user. Kiwi and
  TestLink manage cases but not the execution/evidence plane.
- **On-prem AI is the clearest open lane.** The November 2026 AI-TMS comparison found no vendor
  documenting an AI **assistant/authoring** path for Jira Data Center, TestRail Server or other
  self-hosted editions; ReportPortal documents ML failure analysis, not an LLM assistant. Meanwhile
  79% of teams in the 2026 Pcloudy benchmark are restricted from sending test data to public AI
  APIs, while 76% still use frontier models. That contradiction is the wedge.
- **Flake analytics, impact selection and visual review are separate cloud products.** Currents,
  Trunk, BuildPulse, Datadog, CloudBees, Chromatic, Percy and Applitools each own one slice. None
  joins the slice to manual traceability, a release verdict and a signed export.
- **AI agents generate and run; they do not independently verify.** mabl, QA Wolf and Momentic are
  strong at autonomy and evidence inside their cloud. QA Wolf exports Playwright code; Momentic keeps
  run history and AI memory with the vendor. None is the vendor-neutral, self-hosted check on an
  agent's output.
- **No one signs the release answer.** TestRail, Xray, ReportPortal, Allure and the CI tools show
  numbers; none markets an evidence bundle that a third party can verify offline.

### 14.3 Where each competitor wins, and the wedge

| Competitor strength | Respect it | Lupin wedge |
| --- | --- | --- |
| TestRail/Xray/Zephyr: Jira-native authoring and enterprise habit | own the case repository, not the execution proof | no per-seat, evidence/effectiveness, self-hosted AI, import the history |
| Qase: modern TMS UX and breadth of AI assist | do not fight on the case editor first | local/air-gap, execution analytics and signed evidence |
| ReportPortal/Allure/Kiwi: open or self-hosted analytics | do not dismiss the install base | lighter stack, signed proof, on-prem AI, modern UX, PWA |
| Currents/Trunk/BuildPulse: cross-run flake depth | match the flake rate, impact and quarantine basics | tie flake to cases, release verdict and the proof bundle |
| Datadog/CloudBees: impact and CI observability | match explainability and fallback | self-hosted, no agent data egress, no observability suite required |
| Chromatic/Percy/Applitools: visual review | match approve/reject and baselines | local visual + accessibility evidence beside the run, signed |
| mabl/QA Wolf/Momentic: autonomous generation and repair | do not compete on autonomy | be the independent verification layer for their output; no lock-in |
| Kiwi/TestLink: free case management | keep the price floor honest | execution analytics, AI, evidence and a modern client |

### 14.4 The ten differentiators (the moat)

1. **Self-hosted + air-gapped + on-prem AI.** The combination is not documented by any competitor.
2. **Signed, offline-verifiable proof.** Evidence survives Lupin and can be checked without it.
3. **Provenance on every number.** Source, window, direction and freshness; unknown is never zero.
4. **Test effectiveness, not coverage theatre.** Mutation kill rate, diff coverage, flake cost and
   hygiene in one score, optionally gateable.
5. **Agent-agnostic verification.** Any agent's output is accepted; Lupin never writes the test and
   never auto-applies a proposal.
6. **Manual and automated traceability in one evidence graph.** The case and the run are the same
   story, not two products.
7. **Open evidence schema and full export.** The data-escrow guarantee is a feature, not a PDF.
8. **PWA approvals and push from a self-hosted install.** No native app, no vendor cloud.
9. **No per-seat, per-snapshot or per-run meter in the core.** MIT core, paid support and migration.
10. **CLI-first adoption.** A verdict in seconds before a server exists; the server is for history
    and teams. TMS tools are server-first; CI tools are cloud-first.

### 14.5 The 10/10 bar (measurable, not praise)

| # | Criterion | How it is verified | GA |
| --- | --- | --- | --- |
| 1 | First verdict in under 60 seconds from the CLI, no server | recorded clean-host run | 6.0 |
| 2 | Install on a laptop in minutes; air-gapped install in a bounded runbook | installer and offline bundle transcript | 6.0 |
| 3 | Every number on a release page has a source, window and freshness | provenance test and page audit | 6.1 |
| 4 | Every release verdict exports and verifies offline | tamper/expiry/wrong-key tests | 6.1 |
| 5 | Requirement → case → result → commit is queryable; gaps are named | completeness query and fixture | 6.1/6.4 |
| 6 | Flake rate, cost, owner and expiry; no silent skip | seeded flake corpus and quarantine audit | 6.2 |
| 7 | Impact selection explains every choice, falls back to all, and records a missed-failure review | selection fixture and fallback test | 6.4 |
| 8 | Visual + accessibility review with audit and baseline update | approve/reject e2e, axe serious/critical zero | 6.1 |
| 9 | AI is local/BYO, cited, approved, redacted and eval-gated | no-egress test, citation test, eval regression | 6.2 |
| 10 | One incumbent migrates with a mapping report; everything exports; rollback works | golden fixtures and round-trip export | 6.4 |
| 11 | Scale proof: N-1, restore, soak and one identity provider on the reference install | recorded reference run | 6.4 |
| 12 | Publish the method and the numbers, not vendor-style claims | benchmark harness and release notes | 6.4 |

### 14.6 Packaging and value

- **MIT core, complete.** Verification, evidence, AI, PWA and exports stay in the core. Paid value is
  support/SLA, migration, training, compliance attestation and a signed update channel. If a
  commercial split is ever required, gate **multi-organisation administration, SCIM and long audit
  retention**, never the evidence or the AI path. This is a business decision for the owner; it
  changes no code gate.
- **No meter in the core.** The category taxes seats (TestRail, Xray, Qase, Allure), snapshots
  (Chromatic, Percy, Applitools) and runs (QA Wolf). Lupin's TCO page shows the trade honestly:
  hardware and operations are not free, but the per-seat/per-snapshot/per-run line is absent.
- **Adoption funnel.** `npx`/CLI → GitHub Action → server. The first verdict must not require an
  account, a server or a cloud. The migration offer is the enterprise entry: bring TestRail/Xray/QTest
  history, get a mapping report, leave with an export if it does not fit.
- **Proof assets.** Signed images, SBOM, checksums, an air-gap runbook, the public benchmark and the
  reference-install transcript are sales material because they are evidence.

### 14.7 Market validation before external claims

Do not publish a market claim until it is measured. In 6.0/6.1, record:

- five design-partner interviews across the buyer groups in §14.1, with the exact objection each one
  raised;
- a migration dry run for TestRail, Xray, QTest and Zephyr, with the mapping gaps named;
- one air-gapped install and first verdict;
- the benchmark runs for install, first-verdict, flake and impact;
- the TCO inputs and the self-host footprint on the reference hardware.

The market-evidence file is a 6.0 deliverable; a claim without it stays out of the release notes.

### 14.8 Research notes (public, December 2026)

- QASkills.sh AI test-management comparison, November 2026: a multi-product comparison where AI
  generation and MCP are common, and on-prem Jira Data Center and TestRail Server are left out of AI.
- TestRail (Sembi IQ) and Qase comparison, November 2026: ~$22 and ~$35 per user/month, AI on every
  plan but cloud for TestRail, Qase AI credits, AIDEN retired.
- ReportPortal 26.1 release notes and docs, November 2026: TMS beta, manual launches, MCP, SSO/LDAP
  premium, organization model; self-host stack documented at ~10 containers and 6 GB.
- Allure TestOps / ReportPortal comparison, October 2026: $39/user/month, self-hosted option,
  stability analytics; features read from vendor pages.
- Currents/Trunk/BuildPulse flake comparison, October 2026: cross-run history, impact ranking,
  quarantine with expiry; JUnit ingestion; cloud.
- Datadog Test Impact Analysis docs, 2026: coverage-based selection, tracked files, unskippable
  markers, 5,000-file limit; CloudBees Smart Tests (formerly Launchable) predictive selection with
  confidence/time/target.
- Visual pricing checks, October 2026: Chromatic from $179/month, Percy from $199, Applitools from
  $667; cloud rendering and per-snapshot billing; Applitools lists an on-prem option.
- mabl vs Momentic, December 2026: agent guardrails, test objectives, 13-month evidence, cloud
  execution; QA Wolf per-run pricing and exportable Playwright.
- Pcloudy AI quality infrastructure benchmark, 2026: 79% restricted from public AI APIs, 76% still
  using frontier models, 69% prioritising reliability/orchestration.
- TestMu AI state of AI in quality, November 2026: flaky tests 18.7% and reviewing AI output 17.6%
  of wasted QA time; only 15% gate CI on eval suites.
- Avasant quality engineering radar, 2026: BFSI two in five deals; test effectiveness over coverage;
  agent and tool conformance becomes part of QE.
- Future Market Insights AI-powered testing market, May 2026: $3.3B in 2026, 6.6% CAGR to 2036.

**Caveat:** these are vendor and third-party publications, not our benchmarks. Verify plans and
prices before using them externally; publish only numbers our harness produced.

