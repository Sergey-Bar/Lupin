# SLOs and runbooks

**Written:** 2026-12-11. **Owner:** the installation operator. **Last reviewed:** 2026-12-11.
**Scope:** one single-node reference install. Thresholds suit that install; a larger deployment
should raise them deliberately and record the change.

Every alert in `infra/observability/alerts.yml` names a section here with its `runbook`
annotation, and `scripts/lib/alert-runbooks.test.mjs` fails when one does not.

## Service-level objectives

| Indicator        | Target                                         | Measured from                            |
| ---------------- | ---------------------------------------------- | ---------------------------------------- |
| API availability | 99.9% of scrapes over 30 days                  | `up{job="lupin-api"}`                    |
| API latency      | p95 below 300 ms for `GET /api/v1/*`           | `lupin_http_request_duration_seconds`    |
| API error rate   | below 1% of requests                           | `lupin_http_requests_total{class="5xx"}` |
| Queue lag        | oldest queued job starts within 60 s           | worker claim age                         |
| Ingest success   | 99.5% of uploads accepted                      | `lupin_reporter_events_total`            |
| Runner heartbeat | every runner under 60 s, alert at 5 min        | `lupin_runner_heartbeat_age_seconds`     |
| Storage          | below 80% of the volume, artifacts below quota | node and artifact gauges                 |

The 24-hour soak that would record these against the reference install is `blockedExternal`
until it is run there; this page defines the target, not a claimed measurement.

## Disaster recovery and RPO/RTO

For the opt-in Kubernetes/HA profile, see [Kubernetes and HA profile](./ha.md) for its chart,
backup CronJob and multi-region procedure; its RPO/RTO numbers are design targets until a
cluster drill is recorded.

The single-node profile targets an **RPO of 5 minutes** and an **RTO of 30 minutes**. The
nightly `restore-drill` job in `.github/workflows/nightly.yml` is the recorded drill: it
installs a release, writes a row, runs `./start.sh backup`, writes a second row, restores
the backup, and fails unless the first row is back and the second is gone. The procedure,
last recorded result fields, and recovery boundary are in
[`docs/operations/dr-drill.md`](dr-drill.md).

For a real incident: take the newest complete `backups/lupin-*` folder, confirm its
`SHA256SUMS` and manifest, run `./start.sh restore backups/lupin-<stamp>`, then check
`./start.sh doctor` and the API health endpoint before re-enabling runners. A backup older
than the RPO is an incident in its own right; record the gap against the availability SLO.

## Lupin API down

**Alert:** `LupinApiDown` (critical), `up{job="lupin-api"} == 0` for two minutes.

**First checks:** `./start.sh status`, then `./start.sh logs` for the api service. Look for the
last `listening` line and the first error after it.

**Fix:** restart the api service; if it exits again, capture the log and check the database is
reachable (`pnpm db:check` does not need the API). Do not delete the volume.

**Escalate:** if the API is down more than 15 minutes, the SLO for the day is already missed;
record the incident against the availability row.

## Lupin server errors

**Alert:** `LupinServerErrors` (warning), more than 5% of requests failing for ten minutes.

**First checks:** read the API log for `unhandled error` lines; each carries a request id and a
stable `code`. A single route at 100% is a defect; a spread across routes is often the database.

**Fix:** open the run with the id from the log. If the code is `INTERNAL`, the boundary already
redacted the message; the log line is the evidence.

## Lupin runner silent

**Alert:** `LupinRunnerSilent` (warning), no heartbeat for five minutes.

**First checks:** `./start.sh status`; the runner service and its workspace volume. A runner
that cannot write its spool fails before it sends a heartbeat.

**Fix:** `docker compose -p lupin restart runner`. If it repeats, check the token expiry and the
spool permission (0700).

## Lupin connector failing

**Alert:** `LupinConnectorFailing` (warning), three failures in 30 minutes for one connector.

**First checks:** Settings, the named connection, then "Send test message". A 401 is a rotated
credential; a 429 is the provider's rate limit.

**Fix:** re-enter the credential through the vault; do not write it into a job or a config file.

## Lupin no results

**Alert:** `LupinNoResults` (info), no test result for a day.

**First checks:** the project's last run and whether CI still calls `lupin upload` or the
Playwright reporter. A project with no CI is expected to be silent; mute the alert for it.

## Lupin memory high

**Alert:** `LupinMemoryHigh` (warning), the API above 1.6 GB for fifteen minutes.

**First checks:** `./start.sh logs` for a repeated request; the boundary log has the route.

**Fix:** restart the API to clear the immediate pressure; if it climbs again, collect the logs
and the request ids before the restart, because the second climb is the defect.
