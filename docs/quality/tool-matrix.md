# Tool matrix and support levels — Wave 0.4

**Written:** 2026-12-10, Wave 0.4 of
`.kilo/plans/1796021458635-lupin-production-10-10-plan.md`. No code: this is the declared target
for Wave 4, and the current level each tool actually has today.

## The five support levels

These are the only words a tool may be described with. The capability register keeps the separate
`real` / `mock` / `missing` / `deferred` / `obsolete` status for the capability itself; this matrix
says what a person may expect a tool to do.

| Level       | What it means                                                                      | Evidence a level needs                                                                   |
| ----------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `execute`   | The runner runs the tool from a recipe and maps its report into a canonical result | A recipe row, a report adapter or a documented exit-code-only result, and a recorded run |
| `ingest`    | Lupin parses a report someone else produced                                        | An adapter plus a fixture test in the tool's own output shape                            |
| `detect`    | The project scan recognises the tool and its configuration                         | A `packages/projects` catalog row plus its detection test                                |
| `recommend` | Toolbox suggests the tool, with a reason and evidence                              | A catalog suggestion plus the evidence that produced it                                  |
| `deferred`  | A recorded decision not to support it yet                                          | The decision, and the explicit refusal the API returns                                   |

A tool may be several of the first four at once. `deferred` is exclusive and must name a decision.
`—` in the current column means "no level today"; it is not a sixth level.

## The matrix

Current is as of 2026-12-10. Target is Wave 4. A target level is not a claim; it lands only when its
row in the capability register says `real` and the evidence exists.

| Category          | Tool                    | Current                                   | Target             | Evidence today / what the target adds                                                                                                                                     |
| ----------------- | ----------------------- | ----------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser / E2E     | Playwright              | ingest, detect                            | execute            | `packages/reporter/src/adapters/playwright-json.ts`; catalog `playwright`; isolation is capability `tool.playwright` (`missing`)                                          |
| Browser / E2E     | Cypress                 | detect                                    | execute            | catalog `cypress`; no Cypress JSON adapter yet                                                                                                                            |
| Browser / E2E     | Selenium / WebdriverIO  | —                                         | execute            | none; recipe and report mapping land in 4.2                                                                                                                               |
| Browser / E2E     | Puppeteer               | —                                         | execute            | none; recipe and report mapping land in 4.2                                                                                                                               |
| Unit / component  | Vitest                  | execute (host), ingest, detect            | execute (isolated) | `vitest-json.ts`; catalog `vitest`; the host path is a declared command, not a recipe                                                                                     |
| Unit / component  | Jest                    | execute (host), ingest, detect, recommend | execute (isolated) | `jest-json.ts`; catalog `jest`; jest-junit suggestion                                                                                                                     |
| Unit / component  | Mocha                   | ingest                                    | execute            | `mochawesome-json.ts`; detection and a recipe are missing                                                                                                                 |
| Unit / component  | pytest                  | execute (host), ingest, detect, recommend | execute (isolated) | `pytest-json.ts`, JUnit; catalog `pytest`; pytest-cov suggestion                                                                                                          |
| Unit / component  | JUnit 5 (Maven/Gradle)  | ingest                                    | execute            | `junit-xml.ts`; a host recipe lands in 4.3                                                                                                                                |
| Unit / component  | NUnit / xUnit (.NET)    | ingest                                    | execute            | `nunit-xml.ts`, `xunit-xml.ts`, `trx-xml.ts`                                                                                                                              |
| Unit / component  | Go test                 | ingest                                    | execute            | `go-test-json.ts`                                                                                                                                                         |
| Unit / component  | RSpec                   | ingest                                    | execute            | JUnit XML through `junit-xml.ts`                                                                                                                                          |
| Unit / component  | PHPUnit                 | ingest                                    | execute            | JUnit XML through `junit-xml.ts`                                                                                                                                          |
| Unit / component  | cargo test              | ingest                                    | execute            | JUnit XML (nextest) through `junit-xml.ts`                                                                                                                                |
| API / contract    | Bruno                   | execute, detect                           | execute (isolated) | `apps/runner/src/api-run.ts` (`@usebruno/cli`); catalog `bruno`; capability `quality.api` is `deferred`                                                                   |
| API / contract    | Newman / Postman        | ingest                                    | execute            | `newman-json.ts`                                                                                                                                                          |
| API / contract    | Pact                    | detect                                    | execute, ingest    | catalog `pact`; JUnit or Pact JSON mapping lands in 4.4                                                                                                                   |
| API / contract    | Schemathesis            | detect                                    | execute            | catalog `schemathesis`; JUnit output                                                                                                                                      |
| API / contract    | Dredd                   | —                                         | execute            | none                                                                                                                                                                      |
| Performance       | k6                      | execute, ingest, detect                   | execute (isolated) | `apps/runner/src/k6-execution.ts`, `k6-json.ts`, catalog `k6`; `tool.k6` is `real`                                                                                        |
| Performance       | JMeter                  | —                                         | execute, ingest    | JMeter XML adapter and recipe land in 4.5                                                                                                                                 |
| Performance       | Gatling                 | —                                         | execute, ingest    | Gatling JSON adapter and recipe                                                                                                                                           |
| Performance       | Artillery               | —                                         | execute            | JSON adapter and recipe                                                                                                                                                   |
| Performance       | Locust                  | detect                                    | execute            | catalog `locust`; report mapping and recipe                                                                                                                               |
| Security          | OWASP ZAP               | ingest                                    | execute            | `zap-xml.ts`; `apps/runner/src/zap-execution.ts` exists but no scan is recorded; `tool.zap` is `missing` and `BK-2` owns it                                               |
| Security          | Trivy                   | ingest                                    | execute            | SARIF through `sarif.ts`; a recipe                                                                                                                                        |
| Security          | Grype                   | ingest                                    | execute            | SARIF through `sarif.ts`; a recipe                                                                                                                                        |
| Security          | Semgrep                 | detect, ingest                            | execute            | catalog `semgrep`; SARIF through `sarif.ts`                                                                                                                               |
| Security          | Gitleaks                | detect, ingest                            | execute            | catalog `gitleaks`; SARIF through `sarif.ts`                                                                                                                              |
| Security          | Nuclei                  | ingest                                    | execute            | SARIF/JSON; a recipe                                                                                                                                                      |
| Security          | Dependency-Check        | ingest                                    | deferred           | the CLI needs an NVD API key and a multi-GB feed before it will scan; recipe `dependency-check` is recorded with support `deferred` (MNT-213)                             |
| Accessibility     | axe-core                | ingest, detect                            | execute, ingest    | `axe.ts`; catalog `axe`; capability `quality.accessibility` is `real` for ingestion                                                                                       |
| Accessibility     | Lighthouse              | ingest, detect                            | execute, ingest    | `lighthouse-json.ts`; catalog `lighthouse-ci`                                                                                                                             |
| Accessibility     | Pa11y                   | detect                                    | execute, ingest    | catalog `pa11y`; Pa11y JSON adapter lands in 4.7                                                                                                                          |
| Visual            | Playwright snapshots    | detect                                    | execute            | catalog `playwright-snapshots`; image diff artifact plus finding land in 4.8                                                                                              |
| Visual            | BackstopJS              | —                                         | execute            | recipe and diff artifact land in 4.8                                                                                                                                      |
| Visual            | Percy / Applitools      | —                                         | ingest             | a recorded decision: hosted services, report ingestion only                                                                                                               |
| Mobile            | Appium                  | deferred                                  | deferred           | catalog `appium` (deferred); matrix validation and W3C preview in `apps/api/src/services/device-clouds.ts`; guide `site/guide/mobile.md`; the API answers an explicit 501 |
| Mobile            | Maestro                 | deferred                                  | deferred           | catalog `maestro` (deferred); matrix validation in `apps/api/src/routes/mobile.ts`; guide `site/guide/mobile.md`; the API answers an explicit 501                         |
| Mobile            | Detox                   | deferred                                  | deferred           | catalog `detox` (deferred); CLI validator `tools/lupin-cli/src/mobile-command.ts`; guide `site/guide/mobile.md`; the API answers an explicit 501                          |
| Health / evidence | lcov, Cobertura, JaCoCo | ingest                                    | ingest             | `line-coverage.ts`, `coverage.ts`; capability `quality.diff-coverage` is `real`                                                                                           |
| Health / evidence | CycloneDX, SPDX         | ingest                                    | ingest             | `sbom.ts`; capability `quality.supply-chain` is `real`                                                                                                                    |
| Health / evidence | VEX                     | ingest                                    | ingest             | `vex.ts`                                                                                                                                                                  |
| Health / evidence | Stryker mutation        | ingest, detect                            | ingest             | `mutation.ts`; catalog `stryker`; capability `quality.mutation` is `real`                                                                                                 |
| Health / evidence | Allure / CTRF           | ingest                                    | ingest             | `allure-results.ts`, `ctrf-json.ts`                                                                                                                                       |
| Health / evidence | Lupin test-hygiene      | built-in                                  | built-in           | `test-hygiene-scan.ts`; capability `quality.test-hygiene` is `real`; opt-in `test-effectiveness` findings                                                                 |
| Health / evidence | TestRail / Xray         | —                                         | ingest             | `packages/reporting` imports and exports TestRail, Xray, QTest, Zephyr and Azure Test Plans through round-trip fixtures                                                   |

## Counts and the honesty rule

46 declared tools across the nine categories: **35 targeted `execute`**, **7 `ingest`**, **4
`deferred`**. The program's decision 4 asks for at least 25 tools with at least 15 at `execute`;
the target exceeds both. The counts are of rows, not of names inside a group such as
"CycloneDX, SPDX".

A tool becomes visible in the product only when its capability row is `real` and the recorded run
exists (plan C section 7). Until then the API answers 501 naming the recipe it would need, or the
page shows the level as `ingest`/`detect` and no more. No row may be raised to `execute` on the
strength of an adapter alone: an adapter reads a report someone else produced, which is what
`ingest` means.

## What this changes in the capability register

The register's status vocabulary is unchanged. Its rows keep the capability truth; this matrix is
the tool-facing reading of it. Where the two meet:

- `tool.playwright` is `missing` and the Playwright row here is `ingest, detect`: the adapter
  exists, the isolated execution does not.
- `tool.zap` is `missing` and the ZAP row here is `ingest`: the XML door exists, `BK-2` needs a
  recorded scan before either can move.
- `quality.api`, `quality.performance`, `quality.security` and `quality.mobile` are `deferred`,
  which is why the API and performance tools are targeted in Wave 4 rather than claimed now.
- `quality.accessibility`, `quality.load`, `quality.mutation`, `quality.supply-chain` and
  `quality.diff-coverage` are `real` for the ingestion and adapter the current column names.
