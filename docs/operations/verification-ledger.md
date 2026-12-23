# Verification ledger

This record separates a capability that **exists and is tested** from a claim that has been
**verified against the real external system**. The distinction is the one the
[comparison page](../../site/guide/compare.md) makes and the
[capability register](../migration/capability-register.md) records per feature. A row moves
to `live-verified` only when a dated run against a real account or system is recorded with
its artifact.

## Levels

- **recorded** — a recorded run exists in the repository with its host, image/version,
  input, output and hash.
- **fixture-verified** — a test drives the production adapter against a recorded real file
  or a fake built from the vendor's public API documentation.
- **in-process** — the production code path ran against a local stand-in built to the
  specification (for example an OIDC provider, a PostgreSQL wire server or a fake GitHub
  API); no network call left the process.
- **not recorded** — the capability exists and has unit tests, but no run against the real
  external system has been recorded.

## Current status

| Surface                                                                                          | Current level                                 | Evidence                                                                                       | How to move it forward                                                                         |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| JUnit, Playwright, CTRF, Jest, Vitest, Mocha, Allure ingest                                      | fixture-verified                              | `packages/reporter`, `packages/shared-contracts/src/tool-catalog.golden.json`, reporter suites | Send one report from a real project and keep the run id in the ledger                          |
| `lupin test` CLI against a real HTTP server                                                      | recorded (test suite)                         | end-to-end CLI tests exit 0/1 as designed                                                      | Already a real local HTTP server; no external account                                          |
| Q&A/ZAP baseline scan                                                                            | recorded                                      | `docs/quality/recipe-recordings/zap-baseline.json` (recorded 2026-12-12)                       | Re-run on the reference install with the current image digest                                  |
| GitHub App, check runs, PR comments and delivery sync                                            | in-process / fixture-verified                 | `apps/api/src/test-support/connector-fakes.ts`, `site/guide/connectors.md`                     | Run the opt-in `connectors-live` workflow with a test organisation and record the run id       |
| Jira, Slack, Teams, Telegram, WhatsApp, Signal connectors                                        | fixture-verified                              | `site/guide/connectors.md`; each is fake-verified only                                         | Run `connectors-live` against a real workspace for one connector at a time                     |
| GitLab status and merge-request note                                                             | fixture-verified                              | connector tests; `site/guide/compare.md` lists it as not verified live                         | Run one pipeline against a GitLab project and record the pipeline/note id                      |
| AI provider adapters (OpenAI-compatible, Anthropic, Gemini, Ollama, vLLM, Kilo) and model reword | fixture-verified                              | `packages/automation` gateway tests; `site/guide/compare.md`                                   | Run one briefing through a real provider account with the number-check guardrail observed      |
| OIDC, SAML, SCIM and Cloudflare Access                                                           | in-process                                    | identity suites, `site/guide/compare.md`                                                       | Record one sign-in/SCIM sync against Entra ID or Okta (and Cloudflare if offered)              |
| PostgreSQL 18 persistence and migrations                                                         | recorded (PGlite + integration suites)        | `tests/integration`, `pnpm db:check`, `pnpm tenancy:check`                                     | Run the compose stack on a reference install and record `/api/v1/ready` and a report upload    |
| Docker release bundle on Linux amd64                                                             | recorded (release workflow)                   | `.github/workflows/release.yml` acceptance job: checksum, `start.sh`, sign-in and probe        | Re-verify on each released tag; record the release run id in its PR                            |
| Docker release bundle on Windows/macOS with real Docker                                          | not recorded                                  | start scripts are tested against a fake `docker` on Windows; no real-container run             | Run `start.cmd` / `start.sh` on a clean Windows and macOS host and record the transcript       |
| Mobile device clouds (BrowserStack, Sauce Labs, LambdaTest, Kobiton)                             | not recorded                                  | `apps/api/src/services/device-clouds.ts` returns previews only; `quality.mobile` is `deferred` | Record one Appium session on one provider and attach the report; the recipe/agent path follows |
| Helm Kubernetes/HA chart                                                                         | lint + render recorded in CI; no live cluster | `pnpm helm:verify`, `infra/helm/lupin`, `docs/operations/ha.md`                                | Install on a real cluster, run backup and restore, and record the cluster/drill output         |
| N-1 upgrade (5.2 -> 6.0 -> 7.0)                                                                  | not recorded                                  | `scripts/upgrade-rehearsal.mjs`, ledger `SCALE-2`                                              | Dispatch the rehearsal on the reference install and close `SCALE-2` with the summary           |
| Backup and restore drill                                                                         | not recorded                                  | nightly `restore-drill` job, ledger `SCALE-3`                                                  | Record one nightly run on a released image and close `SCALE-3` with its summary                |
| Real npm publication of the CLI and Playwright reporter                                          | not recorded                                  | release workflow packs tarballs from the release page; npm scope has not been published        | Decide the npm scope, publish a release candidate, and verify `npx -p @lupin/...`              |

## How this record is kept honest

- A row says `live-verified` only with a link to the run or artifact and a date.
- `site/guide/compare.md` "What has and has not been verified" and this table must agree;
  changing one without the other is a review finding.
- A capability that is `deferred` or `missing` in the
  [capability register](../migration/capability-register.md) cannot be `live-verified` here.
- The findings ledger is the defect record; this file is the external-verification record.
  They are separate on purpose: a gate passing against a fake is not evidence about a real
  account.
