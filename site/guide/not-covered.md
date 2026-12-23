# What is not covered

This page exists so a gap is a recorded decision rather than something a reader discovers after
trusting a number. The machine-checked ledger is `docs/quality/findings-ledger.json`; the
real-world verification status of each integration is in the
[verification ledger](https://github.com/Sergey-Bar/Lupin/blob/main/docs/operations/verification-ledger.md).

## Deferred

- **Mobile (Appium, Maestro, Detox).** The device matrix, its offline/API validation and the
  four device-cloud hubs are described on [Mobile approvals and devices](mobile.md), but no device
  farm is wired into the runner and no provider session is recorded. The mobile agent answers an
  explicit `501`, and the tool matrix marks all three `deferred`. A mobile claim needs a recorded
  run, not a recipe.

## Declared but not `execute`

- Playwright execution in an isolated container: the recipe and the backend exist, but no
  execution is recorded, so `tool.playwright` stays `missing` and the matrix current level is
  `ingest`/`detect`.
- Cypress, Selenium/WebdriverIO, Puppeteer: recipes or detection where they exist; no recorded
  execution for the last two.
- Most unit, API, performance, security, accessibility and visual tools: adapters or detection
  are real, execution is a Wave 4 target. See `docs/quality/tool-matrix.md`.

## Needs the reference install

These have a harness or a nightly job but no recorded run, so they are not passes:

- the N-1 upgrade rehearsal (`SCALE-2`);
- the backup and restore drill on a released image (`SCALE-3`);
- the API mutation baseline (`MNT-205`);
- the Quality Index rendering ceiling (`MNT-214`).

## Open and carried limitations

- **Mobile and security agent domains (`BK-2`):** mobile agent runs answer `501`;
  `security.scan` runs the recorded passive ZAP baseline, while `security.run` (active scan)
  and `security.generate` answer `501` by design.
- **Static mutants (`MNT-216`):** the Vitest mutation runner does not execute static mutants;
  the reported score excludes them until that lane is fixed.
- **Picomatch advisory (`REL-6`):** GHSA-fc5q-39xc-vjpf has no patched release yet; the
  exemption in `pnpm-workspace.yaml` carries a review date.
- **Full-tree test timing (`MNT-215`):** the real-k6 cases can exhaust their per-test budget
  when every package runs concurrently; the suite passes alone.
- **Eval significance (`W7-22`):** pooled eval attempts can overstate the significance of an
  overall comparison.
- **Measured quality (`Q-1`):** the complexity ceiling is ratcheted at 12 rather than 10; the
  remaining measured-quality debt is recorded in the ledger.

A green page is not a claim about any item above. `pnpm findings:check` and `pnpm docs:check`
keep this page and the ledger honest.

## Related

- [Tools and support levels](tools.md)
- [Runner and recipes](runner.md)
- [Upgrading](upgrading.md)
- [Known limitations](known-limitations.md)
