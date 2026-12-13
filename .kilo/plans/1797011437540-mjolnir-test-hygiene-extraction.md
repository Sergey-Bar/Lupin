# Plan: take Mjölnir's test-hygiene value into Lupin (no repository merge)

## Goal

Add the one capability Mjölnir has that Lupin does not: a **whole-tree** scan of test
source and CI workflows for the anti-patterns that make a green suite untrustworthy.
The scan is a built-in producer of `CanonicalFinding`s, ingested through the existing
health pipeline and graded by the one authority (`@lupin/projects` `grade()`), never
by a second score.

This is a **vertical slice**, not a merge: no Mjölnir source tree, no `package-lock`,
no second toolchain, no second verdict.

**Baseline facts that constrain the plan**

- `lupin diff-guard` already reports the same classes of defect **on the diff**:
  `TAMPER_KINDS` in `tools/lupin-cli/src/diff-guard.ts` includes `skip-added`,
  `assertion-removed`, `assertion-loosened`, `ci-made-non-failing`, `retry-added`.
  It does not scan the whole tree.
- ESLint already refuses focused/skipped tests in this repository
  (`eslint.config.js`, `FOCUSED_TEST_PROPERTY_SET`), and `.github/review-rules/rules.json`
  already declares `test.disabled`. Those are **this repo's** gates, not a product
  scan of a user's arbitrary repository.
- `packages/projects/src/score/hollow.ts` classifies hollow tests from **runtime**
  producer data. It cannot see a test that never runs, a committed `.only`, or a
  `|| true` in a workflow.
- The health pipeline already has the right seams: `ParsedReport`, `syncFindings`,
  `FINDING_REPORT_FORMATS`, the built-in-scan hook `builtInScans`, and the opt-in
  `test-effectiveness` dimension whose default weight is `0` (invariant HEALTH-3).

## What we take, and what we refuse

| Take | Why | Where it lands |
| --- | --- | --- |
| Whole-tree test/CI anti-pattern detectors | The gap `diff-guard` and `hollow` leave | `packages/projects/src/health/test-hygiene-scan.ts` |
| "Inconclusive is not clean" | A truncated scan must not report the missing files as fixed | `ParsedReport.complete` → `syncFindings.fixAbsent` |
| Deterministic vs heuristic evidence | A heuristic rule must never gate or outrank a proven one | `confidence` on each rule; heuristics default off and are at most `low` |
| Mjölnir's SARIF output as an optional producer | Access to its broader 79-rule corpus with no dependency and no second verdict | `packages/reporter/src/adapters/sarif.ts` classifier + docs recipe |

**Refused, with reasons**

- The worthiness score, L0–L5 trust model, and exit-code contract: a second score and
  a second release decision. Lupin has `health grade`, `QA score`, and `gate`.
- Its static-report HTML renderer, `ForensicsReport`, and generated artefacts: the
  migration spec already rejected these as the product dashboard.
- Its `tree-sitter`/`ts-morph` dependencies: the scanner must stay pure and
  dependency-free, like `agent-config-scan.ts`.
- A repository merge, a workspace package, or a devDependency on `mjolnir-qa`: the
  tool is consumed as an optional producer, never built into this tree.
- Its `packages/playwright-reporter`: `tools/playwright-reporter` is already the
  published, streaming reporter.

## Rule catalogue

All findings land in the **opt-in** `test-effectiveness` dimension, `kind: 'issue'`,
tool `lupin-test-hygiene`. No rule is a hard gate.

### Phase 1 — deterministic (default on)

| Rule id | Detects | Severity | Must-not-fire case |
| --- | --- | --- | --- |
| `test-hygiene/focused-test` | `.only`, `fit`, `fdescribe`, `ftest` in test code | `medium` | the text inside a string, comment, or a test named "only" |
| `test-hygiene/skipped-test` | `.skip`, `xit`, `xdescribe`, `test.todo`, `test.fixme`, `@Disabled`, `@Ignore`, `pytest.mark.skip/xfail`, `t.Skip` | `low` | a variable named `skip`; the text inside a string |
| `test-hygiene/hard-sleep` | `waitForTimeout(`, `time.sleep(`, `Thread.sleep(`, explicit `sleep(`/`delay(` | `low` | `page.waitForSelector`; the text inside a string/comment |
| `test-hygiene/page-pause` | `page.pause()`, a bare `debugger` statement in test code | `medium` | `debugger` in a comment or string |
| `test-hygiene/tautological-assertion` | `expect(true).toBe(true)`, `assert True`, `assertTrue(true)`, literal-equals-itself | `medium` | `expect(true).toBe(false)`; `expect(isReady).toBe(true)` |
| `test-hygiene/empty-catch` | an empty `catch` / `except: pass` in test code | `low` | a catch with a log or rethrow |
| `test-hygiene/ci-masked-failure` | `continue-on-error: true`, `allow_failure: true`, `\|\| true`, `\|\| exit 0`, `set +e`, `if: false` in a check job/step | `high` | `continue-on-error: ${{ matrix.experimental }}`; a non-check step |
| `test-hygiene/unreadable` | a matched file over the size limit or unreadable | `info` | nothing — it is the honest "not checked" row |

Every message is generic (rule, path, line, one sentence). **No line of source is
copied into a finding**, so a test file containing a credential cannot leak it into
the findings table.

### Phase 2 — heuristic (default off; `--heuristics` / `?heuristics=true`)

| Rule id | Detects | Severity |
| --- | --- | --- |
| `test-hygiene/ci-unpropagated-exit` | a check `run:` block with a pipe and no `pipefail`/`set -e` | `medium` |
| `test-hygiene/brittle-selector` | positional/nth-child CSS and long XPath selectors | `low` |
| `test-hygiene/no-assertion` | a test body with no assertion | `low` |
| `test-hygiene/unawaited-assertion` | a promise-returning matcher used without `await` | `low` |

The registry test enforces: every heuristic rule is `defaultEnabled: false` and its
severity is at most `low`; every deterministic rule is enabled.

## Architecture and data flow

```
local checkout ──collector──┐
CI upload (files) ──────────┴─> scanTestHygiene(files) ─> findings (CanonicalFinding)
                                                              │
                                     ingestParsed(format: 'lupin-test-hygiene',
                                                  complete: !truncated)
                                                              │
                                health_reports + syncFindings(fixAbsent: complete)
                                                              │
                                   grade()  ← one authority, test-effectiveness weight 0
```

## Ordered tasks

### Phase 0 — contracts and the inconclusive rule

1. `packages/shared-contracts/src/schemas/health.ts`
   - add `'lupin-test-hygiene'` to `BUILT_IN_REPORT_FORMATS` and
     `FINDING_REPORT_FORMATS` (never an upload format).
2. `packages/shared-contracts/src/schemas/test-hygiene.ts` (new)
   - `TestHygieneUploadBodySchema`: `{ branch?, commit?, files: [{ path, text }] }`
     with `MAX_TEST_HYGIENE_FILES` and `MAX_TEST_HYGIENE_FILE_BYTES`.
   - `TestHygieneScanResultSchema`: `{ branch, filesScanned, ignored, truncated,
     findings, heuristics }`.
   - export from the package index.
3. `apps/api/src/services/health-findings.ts`
   - `SyncInput.fixAbsent?: boolean` (default `true`); gate the `gone` block on it.
4. `apps/api/src/services/repo-health-service.ts`
   - `ParsedReport.complete?: boolean`; pass `fixAbsent: parsed.complete !== false`
     into `syncFindings`.
5. Tests (red first):
   - `packages/shared-contracts` schema test for the new format.
   - `health-findings.test.ts`: a report with `complete: false` does **not** mark a
     missing open finding fixed; `complete: true` does.

### Phase 1 — the pure scanner

6. `packages/projects/src/health/test-hygiene-scan.ts` (new), modelled on
   `agent-config-scan.ts`:
   - `TEST_HYGIENE_TOOL = 'lupin-test-hygiene'`.
   - `isTestHygienePath(path)`: test files (`.test.*`, `.spec.*`, `*_test.*`,
     `test_*.py`, `*Test.{java,kt,cs}`, `conftest.py`, `__tests__/test/tests/spec/specs/e2e`)
     and CI files (`.github/workflows/*.yml`, `.github/actions/*/action.yml`, CircleCI,
     GitLab, Jenkins, Azure, Bitbucket, Travis).
   - `TEST_HYGIENE_RULES` registry with `kind`, `severity`, `dimension`,
     `confidence`, `defaultEnabled`, `helpUri`, `description`.
   - `scanTestHygiene(files, { includeHeuristics = false }): TestHygieneScan`.
   - Reuse the proven lexing ideas from `diff-guard.ts` (`codeOf` strips strings and
     comments; YAML comment stripping); do **not** import across packages at runtime —
     the CLI and the product hold the pattern list twice, and `
     tools/lupin-cli/src/units.test.ts` proves the path list and limits agree, exactly
     as `agent-config` does today.
   - Fingerprint = sha256(ruleId, path, normalised match), never the line.
   - Every message generic; no source text.
7. `packages/projects/src/health/test-hygiene-scan.test.ts`:
   - one must-fire and one must-not-fire fixture per rule;
   - string/comment/fenced-code cases;
   - path filtering, dedupe, line numbers, byte/file cap, `truncated`;
   - every finding parses as `CanonicalFindingSchema`;
   - a fake credential in a fixture never appears in any message.
8. Export the new symbols from `packages/projects/src/index.ts`.
9. `pnpm --filter @lupin/projects test` and `pnpm --filter @lupin/projects typecheck`.

### Phase 2 — ingestion and the local walk

10. `apps/api/src/services/test-hygiene-service.ts` (new), mirroring
    `agent-config-service.ts`:
    - `collectTestHygieneFiles(root)` — bounded walk (`MAX_TEST_HYGIENE_FILES`,
      `MAX_WALK_ENTRIES`, `MAX_DEPTH`), no symlinks, skip `.git`/`DEFAULT_IGNORED`,
      `readCheckedFile` for the size re-check; return `{ files, ignored, truncated }`.
    - `admissible(files)` — repository-relative only, reject `..` and absolute paths,
      slice to the limit and set `truncated`.
    - `ingestTestHygiene(options, projectId, input)` — `ingestParsed` with format
      `lupin-test-hygiene`, one tool `{ name: TEST_HYGIENE_TOOL, version: null }`,
      dimension `test-effectiveness`, `complete: !truncated`.
    - `scanLocalTestHygiene(options, projectId)` — `null` when there is no checkout.
11. `apps/api/src/routes/test-hygiene.ts` (new) — `POST
    /api/v1/projects/:id/health/test-hygiene`, `uploader` guard, body limit,
    `invalidRequest` on a bad body, audit `health.test-hygiene.upload` with counts
    only. Mount it from `repo-health.ts`.
12. Wire `testHygieneScan` beside `agentConfigScan`:
    - `HealthScanOptions`/`RepoHealthOptions` (line ~227);
    - `builtInScans` (line ~1306);
    - `apps/api/src/routes/projects.ts` (~line 427), passing
      `scanLocalTestHygiene({ ...store, ingestParsed }, projectId)`.
13. Fix the same truncation defect in `agent-config`:
    - `AgentConfigScan.truncated`; set it when the walk or `admissible` hits a limit;
    - pass `complete: !truncated` in `ingestAgentConfig`;
    - test that a truncated agent-config scan does not fix an absent finding.
14. Tests:
    - `test-hygiene-service.test.ts` (walk, symlink, traversal, truncation, ingest);
    - `routes/test-hygiene.test.ts` (uploader accepted, viewer/no secret refused,
      result shape, audit);
    - authz: add the route, run `pnpm authz:matrix` (writer, hand-run), commit
      `docs/quality/authz-matrix.json`, then `pnpm authz:check`.

### Phase 3 — CLI and CI path for git-only installs

15. `tools/lupin-cli/src/test-hygiene.ts` (new): collector with the path list and
    limits held twice (tested against `@lupin/projects` in `units.test.ts`).
16. `tools/lupin-cli/src/commands.ts`: `testHygiene(argv, io)` → `POST
    /health/test-hygiene`; `--dir`, `--branch`, `--commit`, `--heuristics`.
17. `tools/lupin-cli/src/cli.ts`: usage line and dispatch entry.
18. `.github/actions/lupin-health/action.yml`: `test-hygiene` input (default
    `'false'`), a step that runs `lupin test-hygiene --dir .` when true.
19. Tests: collector, command (request shape, dry-run, usage errors), the
    path/limit agreement test against `@lupin/projects`, and the composite action's
    `# test-hygiene-patterns:begin/end` bash block (the `agent-config` test at
    `tools/lupin-cli/src/units.test.ts:59-78` is the model).

### Phase 4 — optional Mjölnir SARIF producer (no dependency)

20. `packages/reporter/src/adapters/sarif.ts`:
    - `TEST_EFFECTIVENESS_TOOLS = new Set(['mjolnir', 'mjolnir-qa'])`;
    - `familyDimensions` returns `['test-effectiveness']` for them;
    - `classify` returns `{ kind: 'issue', dimension: 'test-effectiveness' }` after the
      existing secret/vulnerability/licence checks (so a real CVE still goes to
      `dependencies`).
21. Add `fixtures/health/mjolnir.sarif` and a `sarif.test.ts` case: tool,
    dimension, `ruleId` preserved, severity from `level`, schema-valid.
22. Docs only: show the pinned recipe
    `npx mjolnir-qa@6.1.0 --format sarif --output lupin-health-mjolnir.sarif`, then
    upload through `POST /health/reports?format=sarif`. State: run the built-in scan
    **or** Mjölnir, not both, or the same defect appears under two tools. No
    `package.json`, lockfile, catalogue, or `gate-tooling.json` change.

### Phase 5 — docs, register, changelog

23. `site/guide/repository-health.md`: the built-in scanner, the rule table, the
    opt-in `test-effectiveness` dimension, the upload door, the heuristic switch.
24. `site/guide/cli.md`: `lupin test-hygiene` and the action input.
25. `docs/migration/capability-register.md`: add `quality.test-hygiene` (`real` after
    the tests exist) with the qualification, the command
    `pnpm --filter @lupin/projects test`, and the evidence paths.
26. `docs/quality/tool-matrix.md`: one row for the built-in hygiene scanner under
    Health / evidence.
27. `docs/CHANGELOG.md`: one entry.
28. If the truncation defect is confirmed in `agent-config` (it is, by inspection),
    add a ledger row with `.kilo/skills/ledger-row/SKILL.md`, provenance `hand`,
    and evidence to the fix; run `pnpm findings:check`.
29. `pnpm openapi:generate` (needs a build first) and commit `docs/openapi.json`.

## Validation

Run after the phase that introduces it, and the full chain at the end:

```bash
pnpm --filter @lupin/shared-contracts test
pnpm --filter @lupin/projects test
pnpm --filter @lupin/reporter test
pnpm --filter @lupin/api test
pnpm --filter @lupin/cli test
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm authz:check
pnpm db:check
pnpm findings:check
pnpm docs:capability-register
pnpm capability:evidence
pnpm docs:check
pnpm verify
```

Red-first: for each new rule, write the must-fire fixture and the must-not-fire fixture,
run them with the rule absent, watch them fail for the expected reason, then implement.

## Risks and edge cases

- **False positives.** Code is matched with strings and comments removed; heuristics
  are off by default and capped at `low`. A rule that cannot be made quiet on the
  must-not-fire corpus is deleted, not shipped.
- **Duplication with `diff-guard`.** The boundary is explicit: `diff-guard` judges a
  change, `test-hygiene` judges the tree. Neither calls the other; the docs say which
  answers which question.
- **Duplication with ESLint/review `test.disabled`.** The scanner targets an arbitrary
  user repository, where this repo's ESLint config does not exist. It is not run on
  this repo in CI, so it cannot become a second gate here.
- **Truncation.** A partial scan sets `complete: false`, stores its findings, and
  **never** fixes an absent one. The same fix covers `agent-config`.
- **Data leakage.** Findings carry rule, path, line and a generic sentence — never a
  line of source. Tested with a credential-shaped fixture.
- **Path traversal / symlinks.** Reuse `relativePath` and `readCheckedFile`; a file
  outside the checkout is ignored and counted.
- **SARIF misclassification.** The secret/vulnerability/licence checks run first, so
  the Mjölnir family row cannot reclassify a real CVE.
- **Gate budget.** No new root script and no new `verify` step. If a local
  `pnpm test:hygiene` is added later, it is `pr-reporting`, never in `verify`, with a
  `gate-tooling.json` row.

## Out of scope

- Merging the Mjölnir repository, adding it as a workspace package, or adding
  `mjolnir-qa` to `devDependencies` / the pnpm catalogue.
- Its worthiness score, trust levels, exit codes, MCP server, suppressions, or
  static-report renderer.
- Replacing `diff-guard`, the QA score's hollow classification, ESLint's test rules,
  or the Playwright reporter.
- Running the scanner on this repository as a required check.
