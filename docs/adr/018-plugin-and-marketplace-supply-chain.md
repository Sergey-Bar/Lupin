# ADR-018: Plugin and marketplace supply chain

**Status:** proposed
**Date:** 2026-12-19
**Supersedes:** — (reverses the plan E §10 deferral of the plugin/recipe marketplace, public API/SDK and governed MCP writes)

## Context

Plan E §10 deferred the plugin and recipe marketplace, public API/SDKs and governed MCP writes,
naming supply-chain and versioning review as the reason and a conformance suite with a signed
catalog as the unblocker. That deferral kept the product a closed set of producers and one
read-only MCP surface.

The Lupin 7.0 programme (§1.2, §5 and §11 of `.kilo/plans/1797406650327-lupin-7-five-ga-10-10-plan.md`)
brings the marketplace, public API/SDKs, signed event catalog and governed MCP writes into scope
at 11.0. The decision is locked in the programme; this record is `proposed` because the code does
not yet carry the runtime and catalog it describes.

## Decision

**Third parties extend Lupin through a signed, versioned, sandboxed catalog whose output is
evidence, never authority.**

1. **Versioned plugin and recipe schema.** A plugin or recipe declares its schema version, the
   tools and permissions it requests, and the evidence formats it produces. Older majors are
   refused or migrated, never guessed.
2. **Conformance suite before listing.** A candidate must pass the same conformance suite the
   repository's own recipes run, including fixture outputs and the evidence schema version it
   claims. A listing names the suite version that passed.
3. **Signed catalog and pinned digests.** The catalog is signed; every artifact is distributed
   through OCI with a pinned digest and verified before it runs. No unsigned plugin runs. A kill
   switch in the installation disables a plugin or a catalog entry without a release.
4. **Sandboxed runtime.** A plugin runs with the least capability its declaration names, on the
   runner's existing isolation boundary, and cannot read another workspace's data or write to a
   gate's evidence.
5. **The core keeps verification authority.** A plugin's output is ingested as evidence under the
   same contracts as a built-in producer. It cannot approve its own evidence, change a gate policy
   or mark a run passed.
6. **Public API and governed writes share the same boundary.** The API is OpenAPI 3.1 with a
   versioning and deprecation policy; SDKs are typed and conformance-tested; outbound webhooks are
   signed and listed in one event catalog; MCP write tools are opt-in, scoped to a permission and
   audited like any other write.

## Guardrail that keeps the evidence moat

The evidence surface stays open and exportable in the schema, verifiable offline without Lupin,
and a plugin cannot weaken that. Supply-chain review, digest pinning, the conformance suite and
the kill switch make a marketplace addition reviewable before it runs, while the core's gate reads
recorded evidence rather than a producer's claim. Every evidence surface still exports and
verifies offline; no screen-only capability and no plugin-only lock-in.

## Consequences

- Recipes and plugins become a distribution channel without becoming a second authority; the
  repository's own tool matrix and conformance suite remain the reference.
- An air-gapped installation mirrors the signed catalog and verifies digests offline; it does not
  require a hosted account.
- A plugin's permissions and evidence outputs are auditable, and a revoked entry fails closed.
- Public API versioning and the event catalog become release artifacts, so a client can pin a
  version and know its deprecation window.

## Evidence

- `packages/shared-contracts/src/schemas/tool-recipe.ts` — the recipe contract a plugin schema
  extends.
- `docs/quality/tool-matrix.md` and `scripts/tool-matrix-audit.mjs` — the existing tool matrix and
  its audit that every declared tool is measured.
- `.github/workflows/release.yml` — SBOM, provenance, CVE scanning and cosign signing already run
  per image; the catalog reuses that supply chain.
- The programme plan: `.kilo/plans/1797406650327-lupin-7-five-ga-10-10-plan.md`, §1.2, §5 and
  §11 (P1–P3).
