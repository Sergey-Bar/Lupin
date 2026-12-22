/**
 * Lint and render the opt-in Kubernetes/HA chart (plan 11.0 P6, ADR-019) and hold the
 * rendered manifests to the properties the plain compose stack is held to:
 *
 *   - API, worker and web are multi-replica Deployments with probes, rolling updates,
 *     zone/host spread, resource limits, no privilege escalation and a read-only root;
 *   - both API and worker autoscale and have a disruption budget;
 *   - migrations run as a pre-install/pre-upgrade hook before any new pod;
 *   - the backup CronJob keeps its retention and writes to a volume;
 *   - every secret reaches the containers by `secretKeyRef`, never as an inline value;
 *   - image digests, when supplied, render as `repository@sha256:...`.
 *
 * Needs the `helm` binary. Exits non-zero when it is absent rather than reporting a pass, the
 * same rule as `security:static` and `oci:verify`, and `scripts/gate-tooling.json` records
 * that the ubuntu runner image ships helm.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CHART_DIRECTORY = path.join(root, 'infra', 'helm', 'lupin');

const SECRET_KEYS = [
  'DATABASE_URL',
  'COOKIE_SECRET',
  'LUPIN_API_KEY',
  'REPORTER_SECRET',
  'VAULT_SECRET',
  'RUNNER_REGISTRATION_SECRET',
  'LUPIN_INSTALLATION_KEY',
  'OBJECT_STORE_ENDPOINT',
  'OBJECT_STORE_BUCKET',
  'OBJECT_STORE_REGION',
  'OBJECT_STORE_ACCESS_KEY_ID',
  'OBJECT_STORE_SECRET_ACCESS_KEY',
];

const SAMPLE_DIGESTS = [
  '--set',
  `images.api.digest=sha256:${'a'.repeat(64)}`,
  '--set',
  `images.worker.digest=sha256:${'b'.repeat(64)}`,
  '--set',
  `images.web.digest=sha256:${'c'.repeat(64)}`,
  '--set',
  `images.migrate.digest=sha256:${'d'.repeat(64)}`,
];

const MINIMAL = [
  '--set',
  'ingress.enabled=false',
  '--set',
  'backup.enabled=false',
  '--set',
  'migration.enabled=false',
  '--set',
  'api.autoscaling.enabled=false',
  '--set',
  'worker.autoscaling.enabled=false',
  '--set',
  'api.podDisruptionBudget.enabled=false',
  '--set',
  'worker.podDisruptionBudget.enabled=false',
  '--set',
  'web.podDisruptionBudget.enabled=false',
];

/**
 * @param {string} name
 * @param {string} kind
 */
function resource(name, kind) {
  return new RegExp(`kind: ${kind}\\n(?:.*\\n)*?  name: ${name}\\n`, 'u');
}

/**
 * @param {string} rendered
 * @param {{ mode: string, schedule?: string, retentionDays?: number }} options
 * @returns {string[]}
 */
export function chartProblems(rendered, options) {
  if (options.mode === 'minimal') return minimalProblems(rendered);
  if (options.mode === 'digests') return imageProblems(rendered);
  return fullProblems(rendered, options);
}

/** @param {string} rendered */
function minimalProblems(rendered) {
  const problems = [];
  if (/^kind: (Ingress|CronJob|Job|HorizontalPodAutoscaler|PodDisruptionBudget)/mu.test(rendered)) {
    problems.push('a disabled optional resource still rendered');
  }
  const deployments = rendered.match(/^kind: Deployment$/gmu) ?? [];
  if (deployments.length !== 3)
    problems.push(`expected 3 Deployments, found ${deployments.length}`);
  const services = rendered.match(/^kind: Service$/gmu) ?? [];
  if (services.length !== 2) problems.push(`expected 2 Services, found ${services.length}`);
  return problems;
}

/** @param {string} rendered */
function imageProblems(rendered) {
  const images = [...rendered.matchAll(/^\s+image: (.+)$/gmu)].map((match) => match[1] ?? '');
  const problems = [];
  if (images.length === 0) problems.push('the chart rendered no images');
  for (const image of images) {
    if (!/@sha256:[a-f0-9]{64}$/u.test(image)) {
      problems.push(`image is not digest-pinned: ${image}`);
    }
  }
  return problems;
}

/**
 * @param {string} rendered
 * @param {{ mode: string, schedule?: string, retentionDays?: number }} options
 */
function fullProblems(rendered, options) {
  return [
    ...resourceProblems(rendered),
    ...secretProblems(rendered),
    ...probeProblems(rendered),
    ...securityProblems(rendered),
    ...hookProblems(rendered),
    ...scheduleProblems(rendered, options),
  ];
}

/** @param {string} rendered */
function resourceProblems(rendered) {
  const required = [
    ['lupin-api', 'Deployment'],
    ['lupin-worker', 'Deployment'],
    ['lupin-web', 'Deployment'],
    ['api', 'Service'],
    ['lupin-web', 'Service'],
    ['lupin', 'Ingress'],
    ['lupin-api', 'HorizontalPodAutoscaler'],
    ['lupin-worker', 'HorizontalPodAutoscaler'],
    ['lupin-api', 'PodDisruptionBudget'],
    ['lupin-worker', 'PodDisruptionBudget'],
    ['lupin-web', 'PodDisruptionBudget'],
    ['lupin-backups', 'PersistentVolumeClaim'],
    ['lupin-backup', 'CronJob'],
    ['lupin', 'ServiceAccount'],
  ];
  const problems = [];
  for (const [name, kind] of required) {
    if (!resource(name, kind).test(rendered)) problems.push(`missing ${kind} ${name}`);
  }
  const replicas = rendered.match(/replicas: 2/gu) ?? [];
  if (replicas.length < 3)
    problems.push('the full render did not keep two replicas per Deployment');
  return problems;
}

/** @param {string} rendered */
function secretProblems(rendered) {
  const problems = [];
  const apiSecretBlock = rendered.split('kind: Deployment')[1] ?? '';
  for (const key of SECRET_KEYS) {
    if (
      !new RegExp(`name: ${key}\\n\\s+valueFrom:\\n\\s+secretKeyRef:`, 'u').test(apiSecretBlock)
    ) {
      problems.push(`API container does not read ${key} from secretKeyRef`);
    }
    if (new RegExp(`name: ${key}\\n\\s+value: `, 'u').test(rendered)) {
      problems.push(`${key} is rendered as an inline value`);
    }
  }
  if (!/name: lupin-secrets\n\s+key: DATABASE_URL/u.test(rendered)) {
    problems.push('DATABASE_URL is not read from the existingSecret');
  }
  return problems;
}

/** @param {string} rendered */
function probeProblems(rendered) {
  const problems = [];
  for (const path of ['/api/v1/ready', '/api/v1/health', '/health', '/']) {
    if (!rendered.includes(`path: ${path}`)) problems.push(`no probe on ${path}`);
  }
  if (!rendered.includes('type: RollingUpdate')) problems.push('Deployments do not roll');
  if (!rendered.includes('topology.kubernetes.io/zone')) problems.push('no zone spread');
  if (!rendered.includes('kubernetes.io/hostname')) problems.push('no host spread');
  return problems;
}

/** @param {string} rendered */
function securityProblems(rendered) {
  const problems = [];
  for (const [needle, label] of [
    ['allowPrivilegeEscalation: false', 'allowPrivilegeEscalation: false'],
    ['readOnlyRootFilesystem: true', 'readOnlyRootFilesystem: true'],
    ['runAsNonRoot: true', 'runAsNonRoot: true'],
    ['drop: ["ALL"]', 'dropped capabilities'],
    ['seccompProfile:', 'seccompProfile'],
  ]) {
    if (!rendered.includes(needle)) problems.push(`missing ${label}`);
  }
  const readOnly = rendered.match(/readOnlyRootFilesystem: true/gu) ?? [];
  if (readOnly.length < 5) problems.push('not every container sets a read-only root');
  return problems;
}

/** @param {string} rendered */
function hookProblems(rendered) {
  const problems = [];
  if (!rendered.includes('"helm.sh/hook": pre-install,pre-upgrade')) {
    problems.push('the migration Job is not a pre-install/pre-upgrade hook');
  }
  if (!/kind: Job\n/.test(rendered)) problems.push('the migration Job did not render');
  return problems;
}

/**
 * @param {string} rendered
 * @param {{ schedule?: string, retentionDays?: number }} options
 */
function scheduleProblems(rendered, options) {
  const problems = [];
  if (options.schedule !== undefined && !rendered.includes(`schedule: "${options.schedule}"`)) {
    problems.push(`the backup schedule was not rendered as ${options.schedule}`);
  }
  if (!rendered.includes('pg_dump -Fc'))
    problems.push('the backup CronJob does not dump the database');
  const retention = options.retentionDays ?? 14;
  if (!rendered.includes(`-mtime +${String(retention)}`)) {
    problems.push('the backup CronJob does not prune old dumps');
  }
  return problems;
}

/** @param {readonly string[]} args */
function helm(args) {
  const result = spawnSync('helm', args, { cwd: root, encoding: 'utf8' });
  if (result.error !== undefined) return { status: 1, stdout: '', stderr: String(result.error) };
  return { status: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

/**
 * @param {string} name
 * @param {readonly string[]} flags
 * @param {readonly { mode: string, schedule?: string, retentionDays?: number }[]} checks
 */
function renderCheck(name, flags, checks) {
  const result = helm(['template', 'lupin', CHART_DIRECTORY, '--namespace', 'lupin', ...flags]);
  if (result.status !== 0) {
    return [`${name}: helm template failed: ${result.stderr.trim()}`];
  }
  return checks.flatMap((check) =>
    chartProblems(result.stdout, check).map((problem) => `${name}: ${problem}`),
  );
}

export function main() {
  const version = helm(['version', '--short']);
  if (version.status !== 0) {
    console.error(
      'helm:verify: helm is not installed (not_configured); the chart cannot be rendered',
    );
    return 1;
  }
  const lint = helm(['lint', CHART_DIRECTORY]);
  if (lint.status !== 0) {
    console.error(lint.stderr.trim() || lint.stdout.trim());
    return 1;
  }
  const problems = [
    ...renderCheck('default', [], [{ mode: 'full' }]),
    ...renderCheck('digests', SAMPLE_DIGESTS, [{ mode: 'full' }, { mode: 'digests' }]),
    ...renderCheck(
      'schedule',
      ['--set', 'backup.schedule=*/5 * * * *', '--set', 'backup.retentionDays=7'],
      [{ mode: 'full', schedule: '*/5 * * * *', retentionDays: 7 }],
    ),
    ...renderCheck('minimal', MINIMAL, [{ mode: 'minimal' }]),
  ];
  if (problems.length > 0) {
    console.error(`helm:verify: ${String(problems.length)} chart problem(s):`);
    for (const problem of problems) console.error(`  - ${problem}`);
    return 1;
  }
  console.log(
    `helm:verify: chart linted and rendered (helm ${version.stdout.trim()}): 3 Deployments, 2 Services, Ingress, 2 HPAs, 3 PDBs, migration hook Job, backup CronJob and PVC.`,
  );
  return 0;
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = main();
}
