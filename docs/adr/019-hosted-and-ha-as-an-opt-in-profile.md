# ADR-019: Hosted and HA as an opt-in profile

**Status:** accepted (2026-12-22: the chart, migration hook, autoscaling, disruption budgets and
backup CronJob shipped; no live cluster or multi-region drill is recorded yet)
**Date:** 2026-12-19
**Supersedes:** — (reverses the plan E §10 deferral of hosted SaaS and Kubernetes/HA)

## Context

Plan E §10 recorded hosted SaaS and Kubernetes/HA as out of scope by the product plan, and said it
was a product decision rather than a task. [ADR-006](./006-single-node-single-tenant-self-hosted.md)
made the product one node, self-hosted; [ADR-014](./014-deployment-profiles-and-remote-access.md)
added deployment profiles (`solo`, `startup`, `team`, `enterprise`) but kept them a single-node
install with external managed Postgres and object store.

The Lupin 7.0 programme (§1.2, §1.3, §1.7 and §11 P6 of
`.kilo/plans/1797406650327-lupin-7-five-ga-10-10-plan.md`) brings an optional hosted and HA
profile into scope at 11.0. This record is `accepted`: the opt-in chart ships in
`infra/helm/lupin`, `pnpm helm:verify` lints and renders it in CI, and
`docs/operations/ha.md` states what the profile runs and the RPO/RTO design targets. What
is **not** recorded is a live deployment on a Kubernetes cluster or a multi-region drill;
availability claims wait for that record, as the consequences below require.

## Decision

**HA and hosted operation are an opt-in deployment profile, not a second product.**

1. The default remains the single-node compose install. `solo` and an air-gapped installation stay
   first-class and are never degraded by a larger deployment's features.
2. An optional profile adds a Kubernetes/Helm chart, multi-node API and worker replicas,
   autoscaling, managed backups and multi-region disaster recovery. A profile only sets defaults
   and refuses contradictory combinations in the existing startup policy.
3. The core stays MIT with no per-seat, per-snapshot or per-run meter. A hosted provider may
   charge for hosting and support; it does not gate evidence, AI or a capability's CLI/CI path.
4. Every capability keeps a CLI or CI path and every evidence surface exports in the open schema
   and verifies offline whether it ran on one node or several.
5. Identity and exposure rules hold in every profile: LAN mode is still the only way off loopback,
   enforced single sign-on still refuses open browser doors, and a tunnel is still exposure.

## Guardrail that keeps the evidence moat

The hosted option cannot become the only place a proof verifies. The same evidence schema,
offline verification, signed release artifacts and per-workspace boundaries apply on the single
node and on the cluster, and an operator can leave the hosted profile without losing evidence.
A profile is a deployment default; it is never an edition that hides a feature or a number.

## Consequences

- A self-hosted solo install needs no chart and no cluster; its install, upgrade, backup and
  restore paths stay the reference path.
- Multi-node operation adds a documented RPO/RTO and a recorded drill before any availability
  claim, plus the migration and restore rehearsals the single node already runs.
- The rendering, coverage, mutation and complexity budgets continue to apply to the one codebase;
  there is no separate hosted fork to drift.
- Hosted billing, if ever offered, sits outside the core and outside the evidence path.

## Evidence

- `docs/adr/014-deployment-profiles-and-remote-access.md` — the profile defaults and the services
  each one enables.
- `packages/config/src/profiles.ts` and `apps/api/src/startup-policy.ts` — the profile vocabulary
  and the refusals that keep exposure closed.
- `infra/compose/docker-compose.unified.yml` and `scripts/compose-boot.mjs` — the single-node
  default the profile leaves intact.
- `tests/e2e/profiles/profile-matrix.spec.ts` — the required matrix that boots every profile from
  the API's own entry point.
- The programme plan: `.kilo/plans/1797406650327-lupin-7-five-ga-10-10-plan.md`, §1.2, §1.3,
  §1.7 and §11 (P6).

- `infra/helm/lupin/` — the chart: multi-replica API, worker and web Deployments, services,
  Ingress, HPAs, disruption budgets, the pre-install/pre-upgrade migration Job and the backup
  CronJob and PVC.
- `scripts/helm-verify.mjs` and `scripts/lib/helm-verify.test.mjs` — the lint/render gate that
  checks the rendered manifests and the properties it refuses.
- `docs/operations/ha.md` — install, upgrade, autoscaling, backups, RPO/RTO targets and the
  multi-region procedure, with the unrecorded-drill boundary stated.
