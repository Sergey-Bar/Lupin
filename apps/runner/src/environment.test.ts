import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ENV_ALLOWLIST,
  passThroughEnvironment,
  sanitizeEnvironment,
} from './environment.js';

/**
 * The allowlist every adapter that runs repository code shares.
 *
 * It exists because a name denylist cannot know the customer's secret name; these tests
 * assert the three properties that make it stronger — only listed names, no value
 * containing a registered redaction, and the Windows essentials on Windows.
 */
describe('passThroughEnvironment', () => {
  it('keeps the allowlisted names and drops everything else', () => {
    const env = passThroughEnvironment({
      PATH: '/bin',
      HOME: '/home/runner',
      CI: '1',
      DATABASE_DSN: 'postgres://user:pass@host/db',
      GH_PAT: 'ghp_notarealtoken',
      AWS_ACCESS_KEY_ID: 'AKIAEXAMPLE',
    });
    expect(env).toEqual({ PATH: '/bin', HOME: '/home/runner', CI: '1' });
    expect(DEFAULT_ENV_ALLOWLIST).toEqual(['PATH', 'HOME', 'CI']);
  });

  it('drops an allowlisted value that contains a registered redaction', () => {
    const env = passThroughEnvironment({ PATH: '/bin', HOME: '/home/super-secret', CI: '1' }, [
      'super-secret',
    ]);
    expect(env).toEqual({ PATH: '/bin', CI: '1' });
  });

  it('adds the Windows essentials only on win32', () => {
    const candidate = { PATH: 'C:\\bin', SystemRoot: 'C:\\Windows', TEMP: 'C:\\Temp' };
    expect(passThroughEnvironment(candidate, [], 'win32')).toMatchObject({
      PATH: 'C:\\bin',
      SystemRoot: 'C:\\Windows',
    });
    expect(passThroughEnvironment(candidate, [], 'linux')).toEqual({ PATH: 'C:\\bin' });
  });

  it('adds the names an adapter declares, and only those', () => {
    const candidate = { PATH: '/bin', JAVA_HOME: '/opt/java', LANG: 'C.UTF-8', OTHER: 'x' };
    expect(passThroughEnvironment(candidate, [], 'linux', ['JAVA_HOME', 'LANG'])).toEqual({
      PATH: '/bin',
      JAVA_HOME: '/opt/java',
      LANG: 'C.UTF-8',
    });
  });
});

describe('sanitizeEnvironment', () => {
  it('drops a name that looks like a credential and a value containing a redaction', () => {
    const env = sanitizeEnvironment(
      {
        PATH: '/bin',
        GITHUB_TOKEN: 'x',
        DATABASE_DSN: 'postgres://user:secret@host/db',
        SAFE: 'value',
      },
      ['secret'],
    );
    expect(env).toEqual({ PATH: '/bin', SAFE: 'value' });
  });
});
