---
title: Your first hour
description: From a cold checkout to a green change in the order this repository expects, with the command and the signal each step produces.
---

# Your first hour

A cold checkout to a green change, in the order the repository expects. Each step says what you
should see; if you see something else, the next section says where to look.

## Install and start

```sh
pnpm install
cp .env.example .env
pnpm db:migrate
pnpm dev
```

The API listens on `:3000` and the web client on `:5173`. `pnpm install` is also what installs
the git hooks, so the first commit runs the secret scan and the formatter.

If the database is not up, `pnpm db:migrate` is the step that says so; the journal and the
schema are checked by `pnpm db:check`, not by guessing.

## Prove the fast path

```sh
pnpm verify:changed
```

This runs lint, typecheck and tests for the packages that changed since `origin/main`, through
Turborepo, and nothing else. It is the signal to use while working. The full gate is
`pnpm verify`, and it is what a pull request runs.

## Know the two records

- `docs/quality/findings-ledger.json` is the machine-checked defect ledger; `pnpm findings:check`
  fails on a row whose evidence was deleted, a status that moved backwards, or an open Blocker
  with no wave.
- `docs/quality/gate-inventory.md` says which gates block a merge, which only report, and what
  each reporting gate is waiting on. `scripts/gate-tooling.json` is the recorded tier.

Neither is a status page to read once: both fail when they drift from the tree.

## Before a pull request

```sh
pnpm verify
```

Thirteen steps, each unit of work once. A step that exits as `not_configured` has not passed;
`docs/quality/gate-inventory.md` names the tool or reference run it needs.

## When something is red

Start with the step's own message, then the record it names. A red gate is either a defect
(`findings-ledger.json`), a tier that has not graduated (`gate-inventory.md`), or an environment
that lacks a tool (`gate-tooling.json`); fixing the tree to make a red go away without one of
those is the failure all three records exist to make visible.
