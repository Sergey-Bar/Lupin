# ADR-015: Keep the imperative composition root; Effect stays at the bootstrap boundary

**Status:** accepted
**Date:** 2026-12-11
**Supersedes:** — (closes the remaining half of `DEP-3` by decision)

## Context

`apps/api` moved to Effect 4 for ordered, failure-tolerant shutdown. `apps/api/src/bootstrap/`
owns the lifecycle with `Effect.runPromise`/`runSync`, and every route and service is plain
TypeScript with dependencies passed in by `src/index.ts`. That boundary is what `AGENTS.md`
records and what the domain error boundary and the tests are written against.

`DEP-3` recorded the other route: one `ManagedRuntime` built from a `Layer` in `bootstrap/`,
with the Hono entrypoint calling into it for every handler. The argument for it was consistency;
the argument against it is the cost. `src/index.ts` is an imperative composition root of several
hundred lines that already constructs each service explicitly, and a runtime would move that
construction into a Layer and then back out at the edge. The plan's own rule is narrower still:
Effect is used in `bootstrap` only, and a service that is not an Effect program gains nothing
from being run through one.

The alternative closure `DEP-3` names is exactly this: record the decision to keep the
imperative root and the reason, rather than leave the row open until someone rewrites it.

## Decision

Keep the composition root imperative. Effect remains the boundary for process lifecycle in
`apps/api/src/bootstrap/`; it does not construct the handler graph and it is not a `ManagedRuntime`
for the API.

## Consequences

- A new service is constructed in `src/index.ts` like every other one, and its tests construct it
  the same way. There is no second construction path to keep in agreement.
- The `@effect/vitest` helper stays unused; plain Vitest runs every current test, and the helper
  is a convenience rather than a requirement.
- If the root grows to the point where ordered construction and resource scopes are the problem
  it solves, this decision is revisited as a new ADR with that trigger named. Wanting Effect in
  handlers is not that trigger.
- `DEP-3` closes on this record, as its removal condition allows; the Effect version bump and the
  `catchAll` to `catch` change it recorded remain in the tree.
