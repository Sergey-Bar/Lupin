<div align="center">
  <h1>Lupin</h1>
  <p><strong>Every test. One clear answer.</strong></p>
  <p>A self-hosted home for test runs, evidence, and release decisions.</p>
  <p>
    <a href="https://github.com/Sergey-Bar/Lupin/actions/workflows/unified-ci.yml"><img alt="CI" src="https://github.com/Sergey-Bar/Lupin/actions/workflows/unified-ci.yml/badge.svg?branch=main"></a>
    <a href="https://sergey-bar.github.io/Lupin/"><img alt="Docs" src="https://img.shields.io/badge/docs-site-555555"></a>
    <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-555555.svg"></a>
    <!--
      OpenSSF Best Practices badge. Register the project at https://www.bestpractices.dev
      (GitHub sign-in; answers are in docs/OPENSSF-BADGE.md), then replace PROJECT_ID below
      and uncomment the line. Left commented, not placeholdered, so nothing renders a broken
      badge until the id is real. Then reopen the dismissed Scorecard CII-Best-Practices alert.
      <a href="https://www.bestpractices.dev/projects/PROJECT_ID"><img alt="OpenSSF Best Practices" src="https://www.bestpractices.dev/projects/PROJECT_ID/badge"></a>
    -->
  </p>
</div>

<p align="center"><a href="site/guide/install.md"><strong>Get started</strong></a> &nbsp; · &nbsp; <a href="site/guide/concepts.md">Explore the concepts</a> &nbsp; · &nbsp; <a href="https://sergey-bar.github.io/Lupin/">Documentation</a></p>

Lupin is a local-first QA control plane. Send it the reports your test tools already produce — Playwright, JUnit, Allure, k6
or OWASP ZAP, and SARIF, coverage, SBOM and mutation reports for repository health. It keeps each run, retry and artifact together, then shows your team what
passed, what needs attention and what was never measured.

## Try it in 30 seconds, no server

See what it finds on three built-in CI runs:

```sh
npx -p https://github.com/Sergey-Bar/Lupin/releases/download/v7.0.0/lupin-cli-7.0.0.tgz lupin check --demo
```

```text
RED: tests are failing.
11 tests over 3 report(s): 6 passed, 4 failed, 1 flaky, 0 skipped.

4 failure(s), 1 distinct cause(s) - fix these, biggest first:
  4 x expected status 502 to be 200 from POST /api/payments
      checkout.spec.ts › checkout › pays by card
      ...

Flaky tests (2) - fix or quarantine, do not just re-run:
  account.spec.ts › account › updates the address - passed on a retry in 1 of 3 run(s)
  login.spec.ts › login › signs in - passed 2, failed 1 across runs
```

Four red tests, one bug. Then point it at your own JUnit XML, or Playwright, Jest, Vitest, CTRF, Mochawesome or pytest-json-report JSON reports:

```sh
npx -p https://github.com/Sergey-Bar/Lupin/releases/download/v7.0.0/lupin-cli-7.0.0.tgz lupin check -- junit.xml
```

A test that started failing is a regression, not a flake: only a test that changes back again is
called flaky. `--html report.html` writes a page to attach to a pull request, and
`--fail-on-flaky` fails the job on flakiness. Nothing is uploaded anywhere.

### In GitHub Actions

```yaml
- uses: Sergey-Bar/Lupin/actions/check@v7.0.0
  if: always()
  with:
    reports: test-results/**/*.xml
```

The verdict, causes and flaky tests land in the job summary and in one pull-request comment that
is updated on every push. When you want history, gates and a release verdict for the whole team,
run the [server](site/guide/install.md).

![The runs view](docs/assets/runs.png)

## See it in five minutes

Running from source with Node 26 and pnpm:

```sh
pnpm install
pnpm dev          # API on :3000, web on :5173
pnpm demo         # in a second terminal
```

`pnpm demo` registers a sample repository, sends three JUnit runs on one commit, and prints
the cockpit address. Two runs pass and one fails, and the payment test fails once and passes
twice, so Home has both a verdict and a flake to explain. It talks only to a loopback install,
so it needs no account and no network.

## From run to decision

| See the signal                                                           | Keep the evidence                                                 | Make the call                                                                   |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Compare runs and spot flaky retries without losing the original outcome. | Open traces, screenshots and reports from the run they belong to. | Read quality gates that distinguish passed, failed, unknown and not configured. |

## More capabilities

- **One result model for every producer.** Retries are recorded as `flaky`, not as passes.
- **Quality gates** that answer `unknown` or `not_configured` instead of quietly passing.
- **Quarantine** for flaky tests, with a required reason and an audit trail — set aside, never hidden. A quarantined failure excuses itself at the gate and in CI (`lupin test`), and an optional per-project policy quarantines on retry-pass evidence and releases after a clean streak.
- **Live Playwright reporter and balanced CI shards.** `@lupin/playwright-reporter` streams a run with failure traces; `lupin shard` splits files by measured duration. An Allure results importer is on the upload door. See [how Lupin compares](site/guide/compare.md), including what it does not do.
- **Live run updates** over server-sent events, and a runner that executes declared commands outside the API process.
- **A "Now" page** that answers "what needs me?" in five items or fewer, with focus mode, compact density, reduced motion and keyboard shortcuts (`?` lists them).
- **Scheduled reports**, daily, weekly or custom, to Slack, Microsoft Teams, Telegram, WhatsApp, Signal, email or the built-in inbox — see [scheduled reports](site/guide/notifications.md).
- **One server for your whole network.** `LUPIN_LAN_MODE=1` turns on sign-in everywhere, HTTPS with a local certificate, device pairing by QR code, a client allowlist and remote runners — see [LAN mode](site/guide/lan-mode.md).

## Why it is interesting to an SDET

The repository is built the way it asks you to test: every fix starts as a test watched
failing first, coverage and complexity are **ratchets** that can only improve, and every
confirmed defect is a row in a machine-checked
[findings ledger](docs/quality/findings-ledger.json). See
[how this repository tests itself](site/guide/testing-strategy.md) and
[how it is maintained](site/guide/maintenance.md).

## Quick start

You need [Docker](https://docs.docker.com/get-docker/) and nothing else.

1. Download `lupin-<version>.zip` from the
   [latest release](https://github.com/Sergey-Bar/Lupin/releases/latest) and unzip it.
2. Start Docker.
3. Run **`start.cmd`** on Windows (double-click it) or **`./start.sh`** on macOS and Linux.

Your browser opens `http://localhost:8080`, and the terminal prints the key to sign in with.
`stop`, `update` and `uninstall` work the same way; [Install](site/guide/install.md) has the
details. To send a report from CI, see [sending results](site/guide/sending-results.md).

### From source

Requires Node.js 24 and pnpm 11 (`corepack enable` provides it). This runs on the
in-memory store, so nothing else needs installing.

```bash
pnpm install --frozen-lockfile

# Terminal 1: the API
NODE_ENV=development \
LUPIN_API_KEY=local-installation-key-32-characters \
COOKIE_SECRET=local-cookie-secret-32-characters-long \
REPORTER_SECRET=local-reporter-secret-32-characters \
pnpm --filter @lupin/api dev

# Terminal 2: the console
pnpm --filter @lupin/unified-web dev
```

Open `http://localhost:5173`. Sign in with `local-installation-key-32-characters` if asked.
[Getting started](site/guide/getting-started.md) has the PowerShell version and the
PostgreSQL stack, and [sending results](site/guide/sending-results.md) shows the one
`curl` that gets a report from CI into a run.

## Project status

Lupin is at **7.0.0**, built for a single self-hosted install. What works and what does not
is tracked in the [capability register](docs/migration/capability-register.md), the
[findings ledger](docs/quality/findings-ledger.json), and the
[verification ledger](docs/operations/verification-ledger.md). Open gaps today:

- **Mobile agent domain:** the device matrix and the four device-cloud hub contracts are
  available, but no device-farm run is recorded; mobile agent routes still answer
  `501 AGENT_NOT_CONFIGURED` and the Appium/Maestro/Detox recipes are `deferred`.
- **Security agent domain:** `security.scan` runs the passive ZAP baseline through the
  runner; `security.run` (active scanning) and `security.generate` answer `501` by design.
- **Real-world verification:** connectors, GitHub/GitLab delivery and identity providers
  are tested against fakes and in-process providers, not against live accounts. The
  [verification ledger](docs/operations/verification-ledger.md) lists each surface and how to
  raise it to live-verified.
- **Recorded operations drills:** the N-1 upgrade and backup/restore drills have harnesses
  and nightly jobs but no recorded run yet (`SCALE-2`, `SCALE-3`).
- **Agent-config skill scan:** reported in CI, not yet blocking.

`/api/v1/features` reports which domains are available on your install.

## Documentation

| Read                                                         | For                                                      |
| ------------------------------------------------------------ | -------------------------------------------------------- |
| [Core concepts](site/guide/concepts.md)                      | Runs, attempts, results and evidence                     |
| [Quality gates and quarantine](site/guide/quality-gates.md)  | How a run is judged, and how flaky tests are handled     |
| [Architecture](site/architecture.md)                         | The runtime, the evidence chain and the tenancy boundary |
| [Capability register](docs/migration/capability-register.md) | What is implemented, partial or not built yet            |
| [Documentation index](docs/README.md)                        | Everything else, including ADRs and quality records      |

## Contributing

Start with [`.github/CONTRIBUTING.md`](.github/CONTRIBUTING.md). Before a pull request, run `pnpm verify`
(or `pnpm verify:local` on a machine without `semgrep` and `gitleaks`). Security reports go
through [`.github/SECURITY.md`](.github/SECURITY.md).

## License

[MIT](LICENSE) © 2026 Lupin Platform Contributors
