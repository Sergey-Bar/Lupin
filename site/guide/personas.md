---
title: Personas
description: The six QA personas, the three questions each opens Lupin with, and how the view changes without changing permissions.
---

# Personas

A persona changes **presentation**, never access. The API guards are the same for every reader;
a persona reorders what needs you, changes the shortcuts, and names where each number came from.
There is no persona-specific route and no persona-specific permission.

The table lives in `apps/web/src/lib/personas.ts` and is tested as a table: a question whose
source cannot answer it fails the test.

| Persona                    | Opens with                                                                                                 | Landing                |
| -------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------- |
| QA Engineer                | What failed on my change; which tests cannot be trusted; what the change puts at risk                      | `/dashboard/now`       |
| QA Lead                    | Can this release go; is quality moving; which repository needs me                                          | `/dashboard/now`       |
| SDET / Automation Engineer | Where the automation is missing; which tests pass without proving anything; is coverage following the risk | `/dashboard/insights`  |
| Release Manager            | Is the build ready; what changed since the last release; did every report arrive                           | `/dashboard/now`       |
| Engineering Manager        | Are we delivering faster; is quality keeping up; what is blocking the team                                 | `/dashboard/analytics` |
| Developer                  | Did my change pass; which tests do I need; why did this test fail                                          | `/dashboard/runs`      |

## Choosing one

Home has a **Viewing as** selector. The choice is stored in this browser and carried in the
address: `/dashboard/for/qa-lead`. `Everyone` clears it and `/dashboard/now` is the default.
An id this build does not know redirects to `/dashboard/now` rather than inventing a persona.

Severity is never reordered: a failure outranks a caution whatever the persona. Within one
severity, the persona's attention order decides, and the original ranking breaks the tie. The
same order drives the sidebar count, so the page and the count cannot disagree.

## What a persona shows

The dashboard payload is one versioned object (`PersonaViewSchema`): cockpit, readiness, pulse,
flake cost, change risk, repository health and test effectiveness. A reading that could not be
produced is `null` and named in `missing` with a reason; it is never drawn as zero.

Every cockpit metric also prints its source, the window it was read over, and when it was last
read. If you cannot explain where a number came from, it is a bug in the provenance line, not a
reason to trust the number.

## Related

- [Tools and support levels](tools.md) — what each declared tool can do today.
- [Words explained](glossary.md) — run, attempt, evidence, verdict.
