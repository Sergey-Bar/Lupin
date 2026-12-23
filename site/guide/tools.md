---
title: Tools and support levels
description: The five support levels, the categories Lupin declares, and what each level actually promises.
---

# Tools and support levels

A tool is described with one of five levels. The level is a promise about what Lupin does, not a
list of tools someone hopes to add.

| Level       | What it promises                                           | What proves it                            |
| ----------- | ---------------------------------------------------------- | ----------------------------------------- |
| `execute`   | The runner runs the tool from a recipe and maps its report | a recipe, the mapping, and a recorded run |
| `ingest`    | Lupin parses a report the tool produced elsewhere          | an adapter and a fixture test             |
| `detect`    | The project scan recognises the tool and its configuration | a catalog row and its detection test      |
| `recommend` | Toolbox suggests the tool with a reason and evidence       | a suggestion and the evidence             |
| `deferred`  | A recorded decision not to support it yet                  | the decision and the explicit refusal     |

A tool may be several of the first four at once; `deferred` is exclusive. An adapter alone is
`ingest`: it reads a report someone else produced.

## What is at `execute` today, and what is not

`execute` requires a recorded run. At the time of writing the catalog carries digest-pinned
recipes for Playwright, Cypress, k6, ZAP and an Alpine smoke run; only the isolation and k6/ZAP
images have the recorded runs the register names. Playwright execution and the remaining tools
are still `ingest`/`detect` or a declared target, not `execute`.

The full declared matrix, with the current level of every tool and the Wave 4 target, is
`docs/quality/tool-matrix.md` in the repository. That file is the authority; this page explains
the vocabulary and refuses to be a second source of levels.

## Categories

Browser and E2E, unit and component, API and contract, performance, security, accessibility,
visual, mobile, and health or evidence. Mobile is `deferred` until a device farm and a recorded
run exist; the API answers an explicit `501` rather than a pass. The Appium, Maestro and Detox
recipe rows and the device matrix are prepared but not executed — see
[Mobile approvals and devices](mobile.md).

## Related

- [Runner and recipes](runner.md) — how a recipe is written and run.
- [What is not covered](not-covered.md) — the honest gap list.
