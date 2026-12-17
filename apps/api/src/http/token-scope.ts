import type { Permission } from '@lupin/shared-contracts';

/**
 * The permission a request needs from a scoped access token (plan task 7).
 *
 * Only a token can carry scopes; a role guard still decides first, so a scope narrows what a
 * role allows and never widens it. The area is the first path segment after `/api/v1/`, and a
 * read is `GET` or `HEAD`.
 */
const AREAS: Readonly<Record<string, 'settings' | 'ai' | 'connectors'>> = {
  'access-tokens': 'settings',
  'alert-rules': 'settings',
  audit: 'settings',
  dashboards: 'settings',
  features: 'settings',
  identity: 'settings',
  members: 'settings',
  onboarding: 'settings',
  'pairing-codes': 'settings',
  'quality-policies': 'settings',
  'report-subscriptions': 'settings',
  'scim-tokens': 'settings',
  schedules: 'settings',
  settings: 'settings',
  'smart-tags': 'settings',
  'triage-labels': 'settings',
  workspaces: 'settings',
  agents: 'ai',
  automations: 'ai',
  chat: 'ai',
  copilot: 'ai',
  github: 'connectors',
  integrations: 'connectors',
  'notification-channels': 'connectors',
  webhooks: 'connectors',
};

/**
 * The areas a run-scoped token may act on, whatever the method.
 *
 * `mcp` is here because the MCP surface is read-only by construction (its tools issue
 * queries), and `artifacts` because a run's evidence is uploaded and read with the same
 * credential that started the run.
 */
const RUN_AREAS: ReadonlySet<string> = new Set([
  'artifacts',
  'events',
  'jobs',
  'manual-runs',
  'mcp',
  'plans',
  'runners',
  'runs',
]);

/** The read and write permission of each area a request can fall in. */
const PERMISSIONS_OF: Readonly<
  Record<'settings' | 'ai' | 'connectors' | 'tests' | 'runs', readonly [Permission, Permission]>
> = {
  settings: ['settings:read', 'settings:write'],
  ai: ['runs:read', 'ai:use'],
  connectors: ['settings:read', 'connectors:manage'],
  tests: ['tests:read', 'tests:write'],
  runs: ['runs:read', 'runs:write'],
};

export function permissionForRequest(method: string, path: string): Permission {
  const read = method === 'GET' || method === 'HEAD';
  const segments = path.split('?')[0]?.split('/') ?? [];
  const area = segments[1] === 'api' && segments[2] === 'v1' ? (segments[3] ?? '') : '';
  // A read stays a run-domain read on an area with no scope of its own, because every
  // unlisted record a scoped token can read is a QA record. A write does not fall through
  // to `runs:write`: `runs:write` means "start and stop runs", and it used to admit
  // creating projects, dashboards and alert rules. An unlisted write is a settings write
  // unless the area is explicitly a run area.
  const kind = segments.includes('tests')
    ? 'tests'
    : RUN_AREAS.has(area)
      ? 'runs'
      : (AREAS[area] ?? (read ? 'runs' : 'settings'));
  const [readPermission, writePermission] = PERMISSIONS_OF[kind];
  return read ? readPermission : writePermission;
}

/** Whether a token's scopes admit a request; `null` scopes admit everything its role does. */
export function scopeAdmits(
  scopes: readonly Permission[] | null | undefined,
  method: string,
  path: string,
): boolean {
  if (scopes === null || scopes === undefined) return true;
  return scopes.includes(permissionForRequest(method, path));
}
