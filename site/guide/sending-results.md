---
title: Sending results
description: Get a Playwright, JUnit, Allure, k6 or ZAP report into Lupin from any CI job.
outline: deep
---

# Sending results

Your tests already create a report. Send that file to Lupin and inspect the result
alongside its original evidence.

<GuideStoryboard kind="upload" />

## The upload

`POST /api/v1/reporter/upload` takes a multipart form with one `file` part and a few
optional fields. When the API has `REPORTER_SECRET` set, send it as a bearer token.

```bash
curl --fail-with-body \
  -H "Authorization: Bearer $REPORTER_SECRET" \
  -F file=@results.json \
  -F format=playwright \
  -F runId="$CI_PIPELINE_ID" \
  -F branch="$CI_COMMIT_BRANCH" \
  -F commitSha="$CI_COMMIT_SHA" \
  http://127.0.0.1:8080/api/v1/reporter/upload
```

::: details See every upload field

| Field                     | Purpose                                                                                                                                                                                                                                                                                                                                   |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `file`                    | The report. Exactly one file part.                                                                                                                                                                                                                                                                                                        |
| `format`                  | Which adapter reads it: `playwright`, `junit`, `allure`, `k6`, `zap`, `sarif`, `axe`, `pa11y`, `jmeter`, `artillery`, `locust`, `backstop`, `gatling`, `ctrf`, `jest`, `vitest`, `pytest`, `mochawesome`, `trx`, `nunit`, `xunit`, `cucumber`, `robot`, `go-test`, `newman` or `lighthouse`. See below for what happens when you omit it. |
| `runId`                   | Your identity for the run. Omit it and the report's own SHA-256 becomes the id, so a re-upload is a replay rather than a second run.                                                                                                                                                                                                      |
| `branch`                  | Shown on the run and used to filter trends.                                                                                                                                                                                                                                                                                               |
| `commitSha`               | The commit under test.                                                                                                                                                                                                                                                                                                                    |
| `environment`             | Free text, such as `staging`.                                                                                                                                                                                                                                                                                                             |
| `startedAt`, `finishedAt` | ISO 8601 timestamps with seconds, when the report does not carry them.                                                                                                                                                                                                                                                                    |

:::

**Declare the format.** The declared format wins; without it the file name decides, and
the content only decides when neither does. A JUnit file sent as `format=playwright` is
refused with a message saying which format the bytes look like, rather than being parsed
into nonsense.

**Errors name the problem.** A report the adapter cannot read answers
`INVALID_REPORTER_UPLOAD` with the adapter's own reason in `details.adapterMessage` — for
example that a JUnit document contains no test cases — so the fix is in the response.

## Already have the file? One command

You do not have to re-run anything. `lupin results` reads JUnit, Playwright JSON, CTRF,
Jest, Vitest, Mocha and Allure, and detects the format from the file:

```bash
lupin results --file junit.xml --branch main --commit "$GITHUB_SHA"
lupin results --file playwright-report/results.json
lupin results --file allure.json          # jq -s of allure-results/*-result.json
```

It posts to the same test-report door as `lupin test`, so the run, its retries and its
evidence are the same shape. `--format` overrides the detection; a file it cannot recognise
is refused with its name rather than sent to a parser that will fail.

## More test tools

Each of these is read by its own adapter. Produce the file with the command shown and upload it
with the `format` in the second column; `lupin test --format` takes the same names, except
Lighthouse, which is a page budget rather than tests a quarantine can excuse.

| Tool                                   | `format`     | Produce it                                                         | What becomes a test                                                        |
| -------------------------------------- | ------------ | ------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| .NET (MSTest, xUnit, NUnit via VSTest) | `trx`        | `dotnet test --logger trx`                                         | Each result; a data-driven test's rows, not their summary                  |
| NUnit 3                                | `nunit`      | `nunit3-console Tests.dll --result=TestResult.xml`                 | Each `test-case`, under its fixture                                        |
| xUnit.net                              | `xunit`      | `dotnet test --logger "xunit;LogFilePath=results.xml"`             | Each `test`; each row of a theory separately                               |
| Cucumber (JS, JVM, Behave, SpecFlow)   | `cucumber`   | `--format json:cucumber.json`                                      | Each scenario, background included; outline rows told apart by line        |
| Robot Framework 6 and 7                | `robot`      | `robot --output output.xml tests/`                                 | Each test, by its own status rather than its first keyword's               |
| Go                                     | `go-test`    | `go test -json ./... > go-test.json`                               | Each test and subtest; a test that never finished is a failure             |
| Postman (Newman)                       | `newman`     | `newman run collection.json -r json --reporter-json-export r.json` | Each request, with its assertions as steps; no assertions reads as unknown |
| Lighthouse                             | `lighthouse` | `lighthouse <url> --output json --output-path lh.json`             | Each category: 90 or above passes, below fails, unscored is unknown        |

A `.trx` file is recognised by its name; every other XML format must be declared, because XML
on its own does not say which tool wrote it.

## Playwright

Ask Playwright for its JSON reporter, then upload the file:

```bash
npx playwright test --reporter=json > results.json
```

Retries are read from each test's `results[]` history. A test that failed and then passed
on a retry is stored as `flaky`, not as a pass.

## JUnit XML

Almost every runner can write JUnit XML: pytest (`--junitxml=junit.xml`), Maven Surefire,
Gradle, Jest with `jest-junit`, Go with `gotestsum --junitfile`, and more.

```bash
curl -H "Authorization: Bearer $REPORTER_SECRET" \
  -F file=@junit.xml -F format=junit \
  http://127.0.0.1:8080/api/v1/reporter/upload
```

The parser does not expand external entities, caps failure messages, and treats a
truncated or malformed document as a run of `unknown` status — never as a pass.

## Allure

For a team moving off Allure. Allure writes one file per result, so join them into one JSON
document and send it with `format=allure`:

```bash
jq -s . allure-results/*-result.json > allure.json
curl -H "Authorization: Bearer $REPORTER_SECRET" \
  -F file=@allure.json -F format=allure \
  http://127.0.0.1:8080/api/v1/reporter/upload
```

Several results with one identity are one test's attempts, and a test whose attempts disagree
is `flaky`, as for Playwright. Allure lists attachments by file name only, so none are carried.

## Health reports

SARIF, coverage (lcov, Cobertura, JaCoCo and others), SBOM, VEX, mutation, axe and eval
reports are not test runs. They go to the repository health door with
[`lupin upload`](/guide/cli), which names every format it accepts.

## k6 and OWASP ZAP

The same request with `format=k6` (a k6 summary JSON) or `format=zap` (a ZAP XML report).
Each declared k6 threshold becomes a result, evaluated against the metric it names, so a
script that blew its latency budget fails even when every request succeeded. Each ZAP
alert becomes a result: Informational is `skipped`, Low to High is `failed`, and a risk
code this build does not recognise is `unknown` rather than clean.

## In CI

The shortest GitHub Actions step imports the report your runner already wrote:

```yaml
- name: Send results to Lupin
  if: always()
  run: |
    npx @lupin/cli results --file results.json \
      --branch "$GITHUB_REF_NAME" --commit "$GITHUB_SHA"
  env:
    LUPIN_URL: ${{ vars.LUPIN_URL }}
    LUPIN_TOKEN: ${{ secrets.LUPIN_UPLOADER_TOKEN }}
    LUPIN_PROJECT: ${{ vars.LUPIN_PROJECT }}
```

Or post the file yourself, run even when the tests failed:

```yaml
- name: Upload results to Lupin
  if: always()
  run: |
    curl --fail-with-body \
      -H "Authorization: Bearer ${{ secrets.LUPIN_REPORTER_SECRET }}" \
      -F file=@results.json -F format=playwright \
      -F runId="${{ github.run_id }}-${{ github.run_attempt }}" \
      -F branch="${{ github.ref_name }}" -F commitSha="${{ github.sha }}" \
      "${{ vars.LUPIN_URL }}/api/v1/reporter/upload"
```

`if: always()` matters: the run you most need to see is the one that failed.

## Live events instead of a file

A reporter that streams while the suite runs can post events to
`POST /api/v1/reporter/events` — `run:start`, `test:begin`, `test:end`, `run:end` — and
the dashboard updates over server-sent events as they arrive. The event contracts are in
`packages/shared-contracts/src/schemas/reporter-events.ts`, and the full route list is in
[`docs/openapi.json`](https://github.com/Sergey-Bar/Lupin/blob/main/docs/openapi.json).

## Retrying a request safely

A script that creates something (a quarantine entry, a quality gate, a scheduled report, an
issue for a failure cause) can send an `Idempotency-Key` header, any printable value up to 255
characters. The first request runs. A repeat with the same key and the same body gets the first
answer back with `x-idempotent-replay: true`, and nothing is created twice. A repeat with a
different body is refused with `409 IDEMPOTENCY_KEY_REUSED`, and one sent while the first is
still running with `409 IDEMPOTENCY_KEY_IN_FLIGHT`. Only a success is kept, so a refused
request can be retried as it is. Keys are kept for a day, and forgotten when Lupin restarts.

Paged lists answer `{ "items": [...], "nextCursor": "..." }`, with `nextCursor` `null` on the
last page; the runs list keeps its array and puts the next cursor in `X-Next-Cursor`. Pass the
cursor back as `?cursor=` exactly as you got it, with `?limit=` up to 100.
