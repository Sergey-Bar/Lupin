# Disaster-recovery drill

**Written:** 2026-12-19. **Owner:** the installation operator. **Last reviewed:** 2026-12-19.

**Targets:** RPO ≤ 5 minutes (newest complete backup), RTO ≤ 30 minutes (restore, start,
health check, runners re-enabled).

The recorded drill is the nightly `restore-drill` job in
[`.github/workflows/nightly.yml`](../../.github/workflows/nightly.yml). Each run is its own
transcript: the job installs the latest release, writes a `drill-before` gate row, runs
`./start.sh backup`, writes a `drill-after` row, restores the newest backup, and exits non-zero
unless `drill-before` is present and `drill-after` is gone. The workflow writes the before/after
lines to its step summary and keeps the logs with the run.

## Procedure covered by the drill

1. Install the release under test and wait for health.
2. Write a row before the backup (`drill-before`).
3. Run `./start.sh backup` and confirm the manifest and `SHA256SUMS`.
4. Write a row after the backup (`drill-after`).
5. Restore the newest `backups/lupin-*` folder with `./start.sh restore`.
6. Confirm `drill-before` is present and `drill-after` is absent.
7. Run `./start.sh doctor` and re-enable runners only after the API health check succeeds.

## Recorded boundary

A restore replaces the database and stored artifacts from the backup folder. The previous
database is kept as `lupin_previous` until the next restore so an operator can compare before
dropping it. Backups contain `.env` and are secrets: store them off the host and treat access
to them as access to the vault key.
