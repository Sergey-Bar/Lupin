# Lupin 5.2.0 — The Branch Verdict

**Release:** 5.2.0, additive. No existing route, contract or policy changes meaning.
**Theme:** one pull-request check that answers “can this branch merge?”, with the gate, test
impact and flakiness in one verdict, and a product page that explains it.

## What already exists (reuse, do not rebuild)

- `lupin gate --post` posts the gate's status, check run and comment (`tools/lupin-cli/src/github-post.ts`) and its payload already carries annotations.
- `POST /api/v1/projects/:id/health/gate/report` returns the gate verdict, reasons, grade, change risk and GitHub payload (`apps/api/src/routes/projects.ts`, `health-integrations.ts`).
- `diffCoverage` in `packages/reporting/src/diff-coverage.ts` computes changed-line coverage from a coverage map, and the gate already uses it (`packages/projects/src/health/gate.ts`).
- `lupin impact` and its pure `selectTests` (`tools/lupin-cli/src/impact.ts`) select tests by name from changed files; it must move to a shared package so the server uses the same authority.
- `lupin.config.json` → `health` is the checked-in policy (`packages/shared-contracts/src/schemas/health.ts`), including `gate`, `risk`, `agents` and AI governance.
- `QualityPolicy` already has `maxFlakyRate` (default 5%), and the execution store records `flaky` results.
- The run analysis and failure classification exist; the branch verdict links to them rather than repeating them.

## Decisions locked

1. **Verdict inputs:** gate + test impact + flakiness, policy-driven. Green only when all three pass; a changed source file with no measured coverage is `unknown`, never green.
2. **Impact evidence:** coverage map first, then executed-test history / `lupin impact` name selection; neither means `unknown`. No per-test attribution is claimed.
3. **Unknown:** fails by default **when the policy is enabled**; a policy may set `impact.mode: "advisory"` or `blockOnUnknown: false`. A failing test always fails.
4. **Binding:** only runs whose commit equals the pull-request head SHA count. No reuse of an older commit.
5. **Delivery:** one GitHub check per project (`Lupin: <project>`) and one aggregate comment, via the existing CLI and a new composite action. No GitHub App.
6. **Wait:** the CLI polls the server until the head run is terminal, then posts once; a timeout posts a failure naming the run still in progress.
7. **Policy authority:** `lupin.config.json` → `health.branchVerdict` is the authority when the project scan sees it; the installation default applies when it does not. The check states which source and its hash.
8. **No policy means neutral:** the check is `neutral` with “add `health.branchVerdict` to enforce”; it never reddens a team's PRs on day one.
9. **Monorepo:** one check per project, one comment listing all, each linked to its branch page.
10. **Page:** new `/dashboard/branches/:branch?commit=…`, linked from the check and run detail.
11. **Out of scope:** GitHub App, VS Code extension, bot commands in PR comments, merge queue, server-pushed check updates, per-test coverage instrumentation.

## 1. Contracts (`packages/shared-contracts`)

Add `branch-verdict.ts`; export from `schemas/index.ts`.

- `BranchVerdictPolicySchema` (strict):
  ```json
  {
    "enabled": true,
    "impact": { "mode": "enforce", "ignore": ["docs/**", "**/*.md"], "blockOnUnknown": true },
    "waitTimeoutMs": 900000
  }
  ```
  `enabled` defaults `false`. `mode` defaults `"enforce"`. `blockOnUnknown` defaults `true`.
  **Flakiness has one authority:** the branch verdict reads the project's existing
  `QualityPolicy.maxFlakyRate` (default 5%) rather than declaring a second allowance.
- Extend `HealthPolicySchema` with `branchVerdict: BranchVerdictPolicySchema.optional()`; do not rename or move existing keys.
- `BranchVerdictRequestSchema`: `{ branch, commit, base?, pullRequest?, changedFiles: [{ path, status: 'added'|'modified'|'deleted'|'renamed', addedLines?: number[] }] }`; `changedFiles` max 5 000, path max 1 024, `addedLines` max 50 000 per file.
- `ImpactFileSchema`: `{ path, status, state: 'covered'|'partial'|'uncovered'|'unknown'|'not_applicable', changedExecutableLines, coveredLines, tests: [{ id, path, source: 'coverage'|'named'|'history' }], reason }`.
- `BranchVerdictSchema`: `{ version: 'branch-verdict/1', projectId, branch, commit, base, verdict: 'passed'|'failed'|'unknown'|'not_configured', pending, policy: { source: 'lupin.config.json'|'installation-default', enabled, hash }, gate, tests: { runIds, total, failed, flaky, flakyRate, unfinished }, impact: { required, files, uncovered, unknown, ignored }, reasons, evidence: { pagePath, runIds }, github: { checkRun, comment } }`.
- Every `unknown`/`not_configured` carries a sentence naming what is missing; no empty reasons.

Tests: parse each shape; reject a verdict that says `passed` with an unknown required file; reject `passed` with a failed test; reject an impact file with no state.

## 2. Policy (`lupin.config.json`)

- Read through the existing project config merge (`packages/projects/src/config.ts`), not a second file.
- Record the policy's normalised hash and source on the verdict; the check and page show it.
- Default when absent: `enabled:false`, and the server returns `not_configured` with the one-line instruction.
- Validate on project scan; an invalid block is a project-scan diagnostic, never a crash, and the verdict is `not_configured` naming the field.
- Document the block in `site/guide/branch-verdict.md`.

## 3. Pure verdict engine (`packages/reporting`)

Add `branch-verdict.ts`:

- Inputs: project, head commit, base, changed files, gate result, coverage result, run(s) for the head, policy.
- Reuse `diffCoverage` for changed executable lines; reuse `selectTests` (moved from the CLI) for named tests.
- Impact per file:
  - deleted, test, docs or `ignore` match → `not_applicable`;
  - coverage entry present → `covered`/`partial`/`uncovered` by changed executable lines;
  - no coverage entry → `unknown`, even if a test is named after it (the named test is listed, not claimed as coverage).
- Verdict: `failed` if gate failed, any failed test, or flaky rate over policy; `unknown` if pending or required evidence missing and `blockOnUnknown`; `passed` only when every required file is measured and every check passed; `not_configured` when disabled.
- Monorepo aggregate: `passed` only when every enabled project passed; `unknown` if any unknown and none failed.
- Property tests: unknown never becomes passed; a failed test always fails; an ignored file never affects the verdict; the aggregate is order-independent.

## 4. Persistence (migration 0068)

- New `branch_verdict_inputs` table: `id`, `workspace_id` (NOT NULL, restrict FK), `project_id` (NOT NULL, cascade), `branch`, `commit`, `base`, `changed_files` jsonb, `source` (`action`|`cli`|`page`), `created_at`, `updated_at`; unique `(project_id, branch, commit)`.
- Store inputs only; the verdict is derived on read, like campaigns.
- Add the tenancy row to `docs/quality/tenancy-scope.json` with a cross-workspace test.
- Retention: keep the newest 200 rows per project on write; no new sweep.
- `pnpm db:generate` produces `0068_branch_verdict_inputs.sql`; add the migration to the integration list test.

## 5. API

- `POST /api/v1/projects/:id/branch-verdict` (operator): validate the body, normalise and validate every path against the project's repository root (no absolute paths, no `..`, no path outside the root), upsert the input snapshot, evaluate, return `BranchVerdictSchema`.
- `GET /api/v1/projects/:id/branch-verdict?branch&commit&base?` (viewer): read the snapshot and evaluate; if no snapshot, `not_configured` naming the missing input.
- `GET /api/v1/branch-verdict?branch&commit` (viewer): all enabled projects whose `repoPath` matches the action's checkout, for the aggregate comment; each project's verdict in the response.
- Reuse the gate evaluator and `diffCoverage`; do not call the gate HTTP route from the server.
- GitHub rendering stays server-side: extend the existing `githubPayload` builder so the check name is `Lupin: <project>`, the annotations include uncovered/unknown changed files and unquarantined failing tests, and the comment has one row per project.
- Authz: add rows in `docs/quality/authz-matrix.json`; regenerate with `pnpm authz:matrix`.
- Errors: 400 for an invalid path or too many files; 409 for a commit that is not the branch head? No — the action may evaluate an older SHA; accept any explicit SHA and say it is not the current head on the page.

## 6. CLI and action

- Move `selectTests`/`ImpactReport` from `tools/lupin-cli/src/impact.ts` to `packages/projects` (or shared) and import it from both the CLI and the server; delete the CLI copy.
- Add `lupin verdict`:
  ```
  lupin verdict --branch <b> --commit <sha> [--base <ref>] [--project <id>|--all-projects]
                [--changed-files <json|->] [--wait 15m] [--post] [--json]
  ```
  - Without `--changed-files`, read `git diff --name-status --no-renames <base>...HEAD` and added lines from `git diff --unified=0`; with it, use the supplied JSON.
  - Poll `POST /branch-verdict` until `pending:false` or the timeout; on timeout print the unfinished run and exit `EXIT.gateFailed`.
  - `--post` posts one check per project and one aggregate comment via the existing `github-post` helpers; `GITHUB_TOKEN` is never sent to Lupin and `LUPIN_TOKEN` never to GitHub.
- New composite action `actions/verdict@v5.2.0` (mirrors `actions/check` install/download behavior): inputs `url`, `token`, `project` (optional), `base`, `wait`, `github-token`; runs `lupin verdict --post`.
- Keep `lupin gate --post` unchanged for compatibility; it becomes the simple mode the docs point to before a policy exists.
- Tests: CLI request/POST/poll/timeout; GitHub payload for one and several projects; fake GitHub server; no token leakage in error text.

## 7. Web

- Manifest: `{ id: 'branch', path: '/dashboard/branches/:branch', label: 'Branch verdict', visible: false, section: 'runs' }`; add `branchPath(branch, commit)`.
- New `routes/dashboard/branch.tsx` (lazy page) + `branch-page.tsx`.
- Page: status band with the one word and one reason; “what decided it” (gate, impact, flaky); impact table grouped `uncovered`/`unknown`/`covered` with named tests and their source; failing/flaky tests linking to runs; policy source + hash; links to the run(s) and the check.
- A `not_configured` page shows the exact config snippet to enable it; `unknown` names the missing input and the next action.
- Link from run detail and from the check's `details_url`.
- Accessibility: one h1, table captions, focus states, axe clean; no glass beyond chrome; no new page-frame animation.
- Tests: page states (passed/failed/unknown/not_configured/loading/error) with fixtures; route manifest; axe.

## 8. Failure matrix (must be tested)

| Situation | Verdict | Check |
| --- | --- | --- |
| No policy | `not_configured` | `neutral`, comment says how to enable |
| Policy enabled, head run in progress | `unknown`, `pending:true` | poll until timeout |
| Timeout waiting | `unknown` | `failure`, names the unfinished run |
| No run on head SHA | `unknown` | `failure` |
| Gate failed | `failed` | `failure` |
| Flaky rate over policy | `failed` | `failure` |
| Changed source has no coverage | `unknown` | `failure` when `blockOnUnknown`, else neutral |
| Changed source covered, all tests pass | `passed` | `success` |
| Deleted/docs/test files only | `passed` (no required impact) | `success` |
| Two projects, one passed one failed | aggregate `failed`, per-project checks split | comment lists both |
| Base not fetched | CLI usage error with `fetch-depth: 0` guidance | no check posted |

## 9. Docs and release

- `site/guide/branch-verdict.md`: policy block, action YAML, monorepo, failure matrix, and the explicit “named tests are not per-test coverage” limitation; add to nav and `page-journeys.ts`.
- Action README with a minimal workflow and a required-checks note.
- `docs/CHANGELOG.md` 5.2.0 section; `docs/quality/capability-register.md` rows for the verdict and action.
- Version bump with `scripts/versioning.mjs --set 5.2.0`; no breaking upgrade note beyond “add the policy block”.
- Tag and publish only after all gates pass; no push from the implementation agent without explicit instruction.

## 10. Validation

Run after each task, and the full chain before release:

- `pnpm typecheck`, `pnpm lint`, affected Vitest suites, `pnpm coverage:ratchet`.
- API route tests with PGlite; cross-workspace isolation for the new table; authz matrix.
- Contracts tests for every schema and the fail-closed verdict rules.
- CLI tests for polling, timeout, monorepo checks and token isolation.
- Web page tests for all five states plus axe; route manifest; no-scroll if the page exceeds a viewport.
- `pnpm docs:check`, `pnpm test:integration`, `pnpm complexity`, `pnpm duplication`, `pnpm build`.
- E2E: a product spec seeds a project, policy, run and coverage, opens the branch page, and asserts each colour and reason; an action test posts to a fake GitHub API.
- `test:render` is `not_configured` on this host without `DATABASE_URL`; record it, do not claim a pass.

## 11. Risks

- **No per-test coverage.** The page must say “selected by name”, not “these tests cover these lines”; the only measured claim is diff coverage.
- **Long waits.** The CLI poll is capped and fails with the unfinished run named; no server request is held open.
- **Check noise in monorepos.** One check per project is intentional; document branch protection requiring the aggregate or every project.
- **Policy drift mid-PR.** The verdict uses the policy at evaluation time and shows its hash; a policy change after the check is a new evaluation.
- **Path trust.** The caller's changed files are untrusted; validate against the repository root and cap counts before any read.

## Out of scope

GitHub App, VS Code extension, PR comment commands (rerun/quarantine/waive), merge queue,
server-pushed check updates, and per-test coverage instrumentation.
