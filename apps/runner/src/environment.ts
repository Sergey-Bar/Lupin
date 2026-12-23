import { WINDOWS_ENV_ALLOWLIST } from './windows-command.js';

/**
 * The default pass-through allowlist.
 *
 * An **allowlist, not a denylist.** `apps/runner/src/execution.ts` carried a denylist —
 * anything matching `/token|secret|password|credential|api[_-]?key/` is dropped — and it
 * is the weaker shape: it cannot know the name of the secret the customer keeps in
 * `DATABASE_DSN`, `GH_PAT` or `NPM_CONFIG_USERCONFIG`. Every adapter that runs repository
 * code (generic spawn, Playwright, k6, ZAP) now passes this allowlist, and a declared
 * value is the only way another variable reaches the child.
 */
export const DEFAULT_ENV_ALLOWLIST: readonly string[] = ['PATH', 'HOME', 'CI'] as const;

/**
 * The host variables a job may inherit.
 *
 * The name allowlist plus the Windows essentials, and a value containing a registered
 * redaction is refused outright: a job that runs untrusted repository code must not be
 * able to read a credential through a variable nobody classified.
 *
 * @param environment the runner's own environment, the *candidate* set
 * @param redactions secrets the install registered; a value containing one is dropped
 * @param platform injectable so the Windows path is testable on any host
 * @param extra names an adapter needs on top of the default set (ZAP's `JAVA_HOME`)
 */
export function passThroughEnvironment(
  environment: NodeJS.ProcessEnv,
  redactions: readonly string[] = [],
  platform: NodeJS.Platform = process.platform,
  extra: readonly string[] = [],
): NodeJS.ProcessEnv {
  const allowlist =
    platform === 'win32'
      ? [...DEFAULT_ENV_ALLOWLIST, ...extra, ...WINDOWS_ENV_ALLOWLIST]
      : [...DEFAULT_ENV_ALLOWLIST, ...extra];
  const result: NodeJS.ProcessEnv = {};
  for (const key of allowlist) {
    const value = environment[key];
    if (value === undefined) continue;
    if (redactions.some((secret) => secret !== '' && value.includes(secret))) continue;
    result[key] = value;
  }
  return result;
}

/**
 * The name denylist, kept for the adapters that filter before an allowlist.
 *
 * It is the weaker shape — it cannot know the name of a secret kept in `DATABASE_DSN` —
 * and it lives beside the allowlist rather than in `execution.ts` so that one module
 * decides what a repository process may inherit. Nothing should build a child's
 * environment from this alone.
 */
export function sanitizeEnvironment(
  environment: NodeJS.ProcessEnv,
  redactions: readonly string[],
): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(environment)) {
    if (/token|secret|password|credential|api[_-]?key/iu.test(key)) continue;
    if (value && redactions.some((secret) => secret && value.includes(secret))) continue;
    result[key] = value;
  }
  return result;
}
