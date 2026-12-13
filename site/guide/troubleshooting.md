---
title: Troubleshooting
description: The failures a new install actually hits, and the one record that explains each.
---

# Troubleshooting

Every entry names the record that is the authority. Start there rather than changing the tree
until the symptom disappears.

## A tool answers `501`

The body's `code` is `AGENT_NOT_CONFIGURED`, and for browser, API, load and security the `reason`
names the recipe the install would need and the recipes it carries. Check `GET /api/v1/agents`
for what is configured; a domain is configured when an adapter is registered for at least one of
its actions. Mobile is deferred and answers the plain `501`.

## The runner is offline

`./start.sh status`, then `./start.sh logs`. A runner that cannot write its spool never sends a
heartbeat; the spool is created 0700 and refuses a wider permission. Restart the runner service
after fixing the volume, not before.

## A report did not arrive

A recipe that declares a report and produces none is `infra_failed` with the recipe id in
`result.json`, not a passing run with an empty suite. Look in the job's artifacts directory:
`stdout.log`, `stderr.log` and `result.json` are written even when the report is missing.

## A migration fails

`pnpm db:migrate` names the failing step. Migrations are forward-only; do not edit a migration in
place to get past it. `pnpm db:check` verifies the journal and the schema.

## A gate is red

- A defect: `docs/quality/findings-ledger.json`, checked by `pnpm findings:check`.
- A tier that has not graduated: `docs/quality/gate-inventory.md`.
- A tool the host lacks: `scripts/gate-tooling.json`; `not_configured` is not a pass.

`pnpm verify:changed` is the fast signal while working; `pnpm verify` is what a pull request
runs.

## A persona shows nothing

A missing reading is `null` in the payload and named in `missing` with a reason; it is never
drawn as zero. Open `/dashboard/for/<persona>` with a known persona; an unknown id redirects to
`/dashboard/now`. If the selector shows `Everyone`, no persona is stored for this browser.

## Related

- [What is not covered](not-covered.md)
- [Runner and recipes](runner.md)
- [Upgrading](upgrading.md)
