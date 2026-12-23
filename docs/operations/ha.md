# Kubernetes and HA profile

This is the opt-in hosted / high-availability profile from
[ADR-019](../adr/019-hosted-and-ha-as-an-opt-in-profile.md). The default install is still one
node with compose: nothing here replaces it, and a solo or air-gapped install needs none of it.

The chart is `infra/helm/lupin`. Every image must be pinned by `sha256` digest: the chart
refuses to render without one, and `values.schema.json` is closed so an unknown value is an
error. `pnpm helm:verify` lints it and renders it four ways (digest-pinned production, a
five-minute backup schedule, every optional resource switched off, and single-replica
without PDBs), checks the rendered manifests, and proves the chart refuses tag-only images,
unknown values and a Service rename. That gate has been run on a
development host with Helm 3.18.4; **no live Kubernetes cluster deployment or multi-region
disaster-recovery drill has been recorded for this repository**, so the availability numbers
below are the design targets an operator must verify on their cluster, not measurements.

## What the chart runs

| Resource                          | What it is                                                                                                                                                                                |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Deployment/*-api`                | Stateless API replicas (default 2, rolling update with `maxUnavailable: 0`), readiness `/api/v1/ready`, liveness `/api/v1/health`, HPA on CPU, PodDisruptionBudget, zone and host spread. |
| `Deployment/*-worker`             | Lease-renewing worker replicas (default 2), each naming itself with its pod name via the downward API (`WORKER_INSTANCE_ID`), health `/health`, HPA on CPU, PodDisruptionBudget.          |
| `Deployment/*-web`                | The nginx SPA replicas (default 2), `/` health probe, PodDisruptionBudget.                                                                                                                |
| `Service/api`                     | The API Service named exactly `api`: the web image's nginx proxies `/api/` to `http://api:3000`. **One release per namespace** because that upstream name is fixed in the image.          |
| `Service/*-web`                   | The web Service behind the Ingress.                                                                                                                                                       |
| `Ingress/*`                       | `/` to the web Service, `/scim/v2` straight to the API (the web image does not proxy SCIM).                                                                                               |
| `Job/*-migrate-<revision>`        | A Helm `pre-install,pre-upgrade` hook running the migration image, so new API pods never meet an old schema.                                                                              |
| `CronJob/*-backup`                | `pg_dump -Fc` to a PersistentVolumeClaim on the configured schedule, pruning dumps older than `backup.retentionDays`, partial files removed on failure.                                   |
| `ServiceAccount`, HPAs, PDBs, PVC | A non-token-mounting ServiceAccount; `autoscaling/v2` HPAs for API and worker; disruption budgets for all three Deployments when replicas exceed `minAvailable`; the backup PVC.          |

The chart does **not** deploy PostgreSQL, the object store or the runner. Use an external
HA PostgreSQL 18 and a durable S3-compatible bucket (required by the production startup
policy), and register runners from the hosts that hold their browsers, Docker and
toolchains — the runner is the execution boundary and does not belong in a pod that has no
Docker socket.

Every container runs non-root with `allowPrivilegeEscalation: false`, a read-only root
filesystem and every capability dropped; `/tmp` and the artifact or cache paths are emptyDir
volumes. Every credential enters through `secretKeyRef` from one existing Secret
(`existingSecret`, default `lupin-secrets`); no secret is rendered from values. Required
secret keys:

```
DATABASE_URL
COOKIE_SECRET
LUPIN_API_KEY
REPORTER_SECRET
VAULT_SECRET
RUNNER_REGISTRATION_SECRET
LUPIN_INSTALLATION_KEY
OBJECT_STORE_ENDPOINT
OBJECT_STORE_BUCKET
OBJECT_STORE_REGION
OBJECT_STORE_ACCESS_KEY_ID
OBJECT_STORE_SECRET_ACCESS_KEY
```

Create it with your secret manager, External Secrets or Sealed Secrets — never commit it or
put it in a values file, where it would sit in Helm release history.

## Install and upgrade

Prerequisites: Kubernetes 1.29+, Helm 3, an external PostgreSQL 18 connection string, an
S3-compatible bucket, a TLS secret and DNS for the host in `ingress.hosts`.

```sh
kubectl create namespace lupin
kubectl -n lupin create secret generic lupin-secrets \
  # The example URL omits the password; take the full URL from your secret manager.
  --from-literal=DATABASE_URL='postgresql://lupin@db.example.com:5432/lupin?sslmode=require' \
  --from-literal=COOKIE_SECRET="$(openssl rand -hex 32)" \
  --from-literal=LUPIN_API_KEY="$(openssl rand -hex 32)" \
  --from-literal=REPORTER_SECRET="$(openssl rand -hex 32)" \
  --from-literal=VAULT_SECRET="$(openssl rand -hex 32)" \
  --from-literal=RUNNER_REGISTRATION_SECRET="$(openssl rand -hex 32)" \
  --from-literal=LUPIN_INSTALLATION_KEY="$(openssl rand -hex 32)" \
  --from-literal=OBJECT_STORE_ENDPOINT='https://s3.example.com' \
  --from-literal=OBJECT_STORE_BUCKET='lupin-artifacts' \
  --from-literal=OBJECT_STORE_REGION='eu-central-1' \
  --from-literal=OBJECT_STORE_ACCESS_KEY_ID='...' \
  --from-literal=OBJECT_STORE_SECRET_ACCESS_KEY='...'

helm upgrade --install lupin infra/helm/lupin --namespace lupin \
  --set profile=team \
  --set publicAppUrl=https://lupin.example.com \
  --set ingress.hosts[0].host=lupin.example.com \
  --set ingress.tls[0].hosts[0]=lupin.example.com \
  --set images.api.digest=sha256:... \
  --set images.worker.digest=sha256:... \
  --set images.web.digest=sha256:... \
  --set images.migrate.digest=sha256:...
```

Every image requires a `sha256:` digest from the signed release; the chart renders
`repository@digest` and refuses to render without one. `profile` must be `startup`, `team`
or `enterprise`; `solo` is single-node only and the chart's values schema refuses it. The
schema is closed: an unknown key, or an `apiService.name` override the web image's fixed
`api` upstream could not follow, is an error at `helm template` time. The chart
sets `LUPIN_PROFILE`, `ACCESS_CONTROL=enforced` (the profile default) and
`LUPIN_BIND=0.0.0.0` so the API starts behind the cluster network; `TRUST_PROXY=true`
assumes the Ingress overwrites `X-Forwarded-For`, which is the default for ingress-nginx —
if your ingress does not, set it false or the audit trail records a forgeable address.

Upgrades run the migration hook first, then roll Deployments with `maxUnavailable: 0`.
Migrations are forward-only: a rollback returns the code, not the schema. To go back past a
schema change, restore a backup taken before the upgrade.

## Autoscaling and capacity

API and worker HPAs scale on CPU utilization against their requests (default 2..10 replicas
at 70%). A PodDisruptionBudget is rendered only when the Deployment has more replicas than
`minAvailable`; a one-replica install renders none, so a node drain is never blocked by a
budget it cannot satisfy. Worker throughput is also bounded per pod by `worker.slots`; raise slots or
replicas to drain a queue faster. Tune `resources.requests` to what the cluster's metrics
show — the defaults are a starting point, not a sizing study. Runners scale separately on
their own hosts; the API and worker only coordinate them.

## Backups, RPO and disaster recovery

The backup CronJob dumps the database every `backup.schedule` (default `*/15 * * * *`) to the
`backup` PVC, with `backup.retentionDays` (default 14) days of files. That schedule is the
**database** RPO: set `*/5 * * * *` for a five-minute RPO, or rely on the PostgreSQL
provider's continuous backup / WAL archiving for a lower one. Artifacts live in the object
store; turn on bucket versioning and cross-region replication there, because the chart's
PVC holds dumps only.

Targets for a cluster deployment (design targets, not a recorded drill):

- **RPO ≤ 5 minutes** for the database with the 5-minute schedule or provider WAL archiving,
  and for artifacts with replicated object storage.
- **RTO ≤ 30 minutes** to a healthy primary region: restore the newest dump (or promote the
  standby), run `helm upgrade` so the migration hook applies any forward migrations, roll
  the Deployments, and check `/api/v1/ready`.

Off-cluster copy is required: the PVC is node-local storage. Snapshot it with your storage
class or copy each dump to another region with `aws s3 sync` / `rclone` in a sidecar or
scheduled job. Copy the Secret's VAULT_SECRET with the backup: sealed credentials cannot be
opened without it.

Restore into a new database or a stopped install:

```sh
# Stop the API and worker first so nothing writes while the dump loads.
kubectl -n lupin scale deployment/lupin-api deployment/lupin-worker --replicas=0
# Copy the dump out of the PVC (kubectl cp) and restore it with the pinned postgres image.
pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL" lupin-<stamp>.dump
# Bring them back; the pre-upgrade migration hook applies anything newer than the dump.
helm upgrade lupin infra/helm/lupin --namespace lupin -f values-prod.yaml
```

Multi-region: run a warm standby cluster with a replicated PostgreSQL standby (asynchronous
cross-region streaming or the provider's managed replica), cross-region bucket replication,
and the same chart values pointing at the standby endpoints. On a regional loss, promote the
database and the bucket, repoint `DATABASE_URL` and `OBJECT_STORE_ENDPOINT` in the Secret,
and run `helm upgrade` in the standby cluster. Keep DNS/latency routing outside the chart.
Record the first real drill in `docs/operations/runbooks.md` with the date and measured RPO /
RTO before making an availability claim; until then the line above in the adr stays true.

## Known limits

- One release per namespace because the web image's nginx upstream is the fixed host `api`.
- The backup CronJob is a single writer (one replica, `concurrencyPolicy: Forbid`) on a
  ReadWriteOnce volume; it is not itself highly available.
- The chart does not run the runner, PostgreSQL, an object store or an ingress controller.
- No NetworkPolicy ships; add one for your CNI and ingress namespace if you need pod-level
  egress control.
- The migration hook holds no transaction across pods: it is a job, and Helm waits for it, so
  two `helm upgrade` runs against one release must not overlap (Helm serialises same-release
  operations; CI should not run a second pipeline against the same release).
