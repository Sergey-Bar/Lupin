---
title: Upgrading
description: The N-1 to N upgrade, migrations, backup, rollback, and what has to be recorded before an upgrade claim is made.
---

# Upgrading

Migrations are forward-only. An upgrade runs the migration graph in journal order; it does not
rewrite history and it does not run a migration from an older branch.

## Before

1. Back up the database and the artifact volume. A backup that has not been restored is a file,
   not a backup.
2. Note the running image digests (<code v-pre>docker compose ps --format '{{.Image}}'</code>).
3. Read the release notes and `CHANGELOG.md` for the version you are moving to.

## Upgrade

```sh
docker compose -p lupin pull
docker compose -p lupin up -d
pnpm db:migrate
```

`pnpm db:check` verifies that the journal and the schema agree. If an upgrade fails, the failing
step is named by `db:migrate`; do not edit a migration in place to get past it.

## Rollback

Rolling back the **image** is supported: pin the previous digests and bring the stack up. Rolling
back a **migration** is not automatic. If the new image wrote data an older image cannot read,
restore the backup from step 1 instead of reversing the schema.

## What is recorded, and what is not

The commands above are the operator procedure. The N-1 → N drill, the backup/restore drill and a
rollback rehearsal are `blockedExternal` until they run on the reference install; this page does
not claim they passed. `pnpm upgrade:rehearse` is the harness, not the evidence.

For the 5.x notes that shipped with this dashboard, see [Upgrade notes](upgrade-5.md).

## Related

- [What is not covered](not-covered.md)
- `docs/operations/runbooks.md` in the repository — SLOs and alert runbooks.
