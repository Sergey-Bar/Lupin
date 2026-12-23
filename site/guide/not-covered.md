---
title: What is not covered
description: 'The honest gap list: what Lupin does not do, what is deferred, and what needs a recorded reference run before it may be claimed.'
---

# What is not covered

This page exists so a gap is a recorded decision rather than something a reader discovers after
trusting a number.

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

These are `blockedExternal`; they are not passes:

- the 24-hour soak against a released image (`SCALE-1`);
- app mutation (`MNT-205`);
- the full acceptance run that closes Wave 7.

## Open defects

- `MNT-207`: live log streaming. Logs are redacted and collected; they are not streamed live.
- `MNT-210`: the mutation ratchet is below its floor for `packages/shared-contracts`.
- `MNT-211`: dependency policy has resolved-version drift and overrides past their review date.

A green page is not a claim about any item above. `docs/quality/findings-ledger.json` is the
machine-checked record, and `pnpm findings:check` is what keeps this list honest.

## Related

- [Tools and support levels](tools.md)
- [Runner and recipes](runner.md)
- [Upgrading](upgrading.md)
