# API versioning and deprecation policy

The public API is described by one OpenAPI 3.1 document, generated from the routes the composed
server registers. This page is the policy a client can rely on when that document changes.

## SDK conformance

Four typed clients ship in `packages/sdk/` — TypeScript, Python, Go and Java — and each descriptor
(`packages/sdk/*-package.json`) owns its package directory, test command and required toolchains.
`pnpm sdk:conformance` reads those descriptors and runs every suite against the same contract
(list runs with a limit and bearer token, typed error mapping and the question endpoint); a
missing toolchain fails the run rather than being skipped, and `--list` prints the plan without
executing it. The `sdk-conformance` CI job installs Node, Python, Go and Java and runs the gate on
every pull request. A client change that adds an endpoint updates all four suites in the same
commit.

## Versioning

- **The version is in the path.** Every route lives under `/api/v1`; the decision is
  [ADR-005](../adr/005-path-versioning.md). There is no version header and no content negotiation
  that switches shapes.
- **`v1` is additive.** A new route, a new optional request field, a new response field, a new
  enum value a client can ignore and a new event type are compatible changes. They ship in `v1`
  without a prefix change.
- **A breaking change is a new prefix.** Removing or renaming a route or field, making an
  optional request field required, narrowing a type, changing a status code a client branches on
  or changing the meaning of an existing value is `/api/v2`. The two prefixes may run side by side
  while clients migrate.
- **The contract is generated, not hand-edited.** `docs/openapi.json` is produced by
  `pnpm openapi:generate`, and the drift check fails when the routes and the committed document
  disagree. A route change and its OpenAPI update land in the same commit.
- **Schemas are the shared contracts.** Request and response shapes are the Zod schemas in
  `packages/shared-contracts`; the OpenAPI document and the runtime validation read that one
  source.

## Deprecation

1. **Mark before removing.** A deprecated route, field or parameter carries `deprecated: true` in
   the OpenAPI document and a sentence in its description naming the replacement.
2. **Say it in the response.** Requests to a deprecated route receive `Deprecation` and `Sunset`
   response headers, and the `Sunset` date is at least one minor release after the deprecation is
   announced.
3. **Record it.** The status change is one line in `docs/CHANGELOG.md`, the guide page that names
   the route is updated, and a deprecation is never silent in a release note.
4. **Keep the shape until removal.** While a route is deprecated its response shape, status codes
   and authentication do not change; a security fix is the only reason to change behaviour, and
   it is called out as one.
5. **Remove only in a new prefix or a major release.** A deprecated `v1` route is removed at the
   earliest in the next major release, after the sunset window has passed, and the removal is
   noted with the version that took it out. `v1` clients that never migrated are directed to
   `v2`, not broken by a silent 404.

## Compatibility checks

- A change to a route, a guard, a response schema or an error code regenerates the OpenAPI
  document, the authz matrix and the capability register in the same change; the gates compare
  all three.
- A typed SDK pins one API major and is generated or checked against that prefix's document.
  A deprecation is reflected in the SDK's release notes before the route is removed.
- An installation that never upgrades its client keeps the contract its prefix promised; no
  cockpit screen or first-party client is allowed to read a private route the public document
  does not describe.
- Offline evidence surfaces are versioned with the evidence schema rather than the API prefix:
  an exported proof verifies without a server, so an API deprecation never changes how a proof
  exported earlier is read.

## Related

- [ADR-005 — the API is versioned by path prefix](../adr/005-path-versioning.md)
- [ADR-018 — plugin and marketplace supply chain](../adr/018-plugin-and-marketplace-supply-chain.md)
- `docs/openapi.json` — the generated document
- `site/guide/cli.md` — the client that calls it
