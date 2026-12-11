---
title: Runner and recipes
description: The two execution backends, what a recipe declares, and how a tool is added without a code branch.
---

# Runner and recipes

The runner has one seam for **where** a job runs and one catalog for **what** runs.

## Backends

- `host` runs the job in the runner's process tree. It is the weaker isolation and says so
  (`isolation: process`). It is the default when a recipe names no backend.
- `container` runs one container per job: a digest-pinned image, a read-only root, the workspace
  mounted read-only, only the artifact directory writable, `--network none`, every capability
  dropped, `no-new-privileges`, uid/gid 65532, and CPU/memory/PID limits. The deadline kills the
  container by name as well as the client.

A job that names a backend this runner does not have is a `CONFIG_FAILED`; it is never downgraded
to a weaker one. A container recipe outside solo mode must name its image by digest
(`@sha256:...`); a tag is refused.

## Recipes

A recipe is a row in `packages/shared-contracts/src/tool-catalog.ts`, validated by
`ToolRecipeSchema`. It declares:

- category, backend, image, argv, and the environment keys it may receive;
- mounts (workspace, cache, artifacts) and whether each is read-only;
- report globs and the format the existing adapters read, or no report for an exit-code tool;
- timeout, network policy, healthcheck, support level and the evidence row.

`executeRecipe` reads the row and never the tool's name: it resolves the mounts, passes only the
allowlisted environment, runs on the selected backend, writes the logs and `result.json`, and
returns the report as an artifact for the upload adapters. A recipe that declares a report and
produces none is `infra_failed`; an exit-code tool is passed or failed with no invented tests.

Adding a tool is a row plus a fixture and a recorded run. If you find yourself adding a branch in
the executor, the recipe is missing a field.

## What is configured

`GET /api/v1/agents` answers from the tool SDK registry. A domain with no adapter answers `501`;
for browser, API, load and security the body also names the recipe it would need and the recipes
the install carries. Mobile is `deferred` until a device farm is recorded, so it answers the
plain `501`.

## Related

- [Tools and support levels](tools.md) — what each declared tool can do today.
- [Your first hour](first-hour.md) — the commands.
