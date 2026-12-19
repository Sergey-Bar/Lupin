# ADR-016: Multi-workspace and organisations at real volume

**Status:** accepted
**Date:** 2026-12-19
**Supersedes:** — (reverses the plan E §10 deferral of multi-workspace at real volume and amends [ADR-006](./006-single-node-single-tenant-self-hosted.md) on tenancy)

## Context

Plan E §10 deferred multi-workspace at real volume — memberships, roles, quotas and a
generated isolation matrix — and said it needed an ADR before work could start.
[ADR-014](./014-deployment-profiles-and-remote-access.md) then introduced several workspaces per
install on the `team` and `enterprise` profiles, with `WORKSPACE_ID` becoming the default
workspace rather than the only one, but membership management, per-workspace quotas and retention,
and a generated isolation matrix were not part of that record.

The Lupin 7.0 programme (§1.3 and §7.0-c of
`.kilo/plans/1797406650327-lupin-7-five-ga-10-10-plan.md`) reverses the deferral. An organisation
needs several workspaces, people belong to more than one, and a compliance reviewer expects the
tenant boundary to be proven rather than described.

## Decision

**The product keeps one self-hosted MIT install and adds organisations, workspaces and
memberships on the boundary `WORKSPACE_ID` already established.**

1. An **organisation** owns workspaces; a **workspace** owns every quality record; a **person**
   has one account across the installation and a **membership** per workspace with a role.
2. The web client carries a workspace switcher. Each workspace has its own settings, quotas and
   retention settings, and a workspace admin manages only that workspace's memberships.
3. The existing default workspace is migrated in place: a single-workspace install continues to
   read and write the same rows, and `solo` behaves as it did before ADR-014.
4. `WORKSPACE_ID` remains the only tenancy boundary. There is still no row-level security, and
   every workspace-scoped read or write carries `workspace_id` from the credential, never from a
   request body.
5. Every workspace-scoped table declares `workspace_id` NOT NULL, a `restrict` foreign key onto
   `workspaces`, and an index leading with `workspace_id`. Each table has a row in
   `docs/quality/tenancy-scope.json` and an isolation test or a stated reason.
6. A **generated isolation matrix** runs every workspace-scoped route against a second workspace
   on real PostgreSQL in CI. A route with no row or no isolation proof is not complete.

## Guardrail that keeps the evidence moat

A cross-workspace read or write is a Blocker, not a bug to schedule. The generated matrix and the
tenancy register are the proof, and both read the route table and migration graph rather than a
hand-written list, so a new route cannot ship without its isolation row. The scorecard criterion
`security.tenancy-matrix` fails until that generated matrix is committed and checked in CI.

## Consequences

- Multi-workspace is an opt-in capability of the `team` and `enterprise` profiles; `solo` stays
  the single-workspace default and is never degraded by the larger installation.
- A workspace admin can no longer change a person's installation-wide account; that remains the
  installation admin's and the default workspace's authority, as ADR-014 amended it.
- The migration from one default workspace is reversible only by restoring a backup, so it ships
  with a rehearsal and a restore drill rather than with a note.
- Quota and retention settings are per workspace and are enforced at the store boundary, not only
  in the interface.

## Evidence

- `apps/api/src/http/workspace-dispatch.ts` and `apps/api/src/http/workspace-lookups.ts` — one
  composition per workspace and the request-to-workspace lookup.
- `apps/api/src/routes/workspaces.ts` and `packages/db/drizzle/0028_workspace_hard_boundaries.sql`
  — workspace management and the hard tenancy boundary every scoped table carries.
- `docs/quality/tenancy-scope.json` and `scripts/tenancy-check.mjs` — the per-table register and
  its gate.
- `apps/api/src/routes/workspace-isolation.test.ts` — cross-workspace isolation on the API routes.
- `packages/config/src/profiles.ts` — the deployment profiles that select the workspace posture.
- The programme plan: `.kilo/plans/1797406650327-lupin-7-five-ga-10-10-plan.md`, §1.3, §4 and
  §7.0-c.
