import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { run } from './cli.js';
import { EXIT } from './errors.js';
import { parseMobileMatrix } from './mobile-command.js';

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function withMatrix(value: unknown): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'lupin-mobile-'));
  temporary.push(dir);
  await writeFile(path.join(dir, 'devices.json'), JSON.stringify(value));
  return dir;
}

function io(cwd: string) {
  const out: string[] = [];
  const err: string[] = [];
  return {
    stream: {
      env: {},
      cwd,
      fetch: globalThis.fetch,
      now: () => new Date('2026-12-22T09:00:00.000Z'),
      out: (line: string) => out.push(line),
      err: (line: string) => err.push(line),
    },
    out,
    err,
  };
}

const MATRIX = {
  version: 1,
  framework: 'appium',
  app: { id: 'build-1', url: 'https://cdn.example.com/app.apk' },
  devices: [
    { id: 'Pixel 8', platform: 'android', osVersion: '14', provider: 'browserstack' },
    { id: 'iPhone 15', platform: 'ios', provider: 'saucelabs' },
  ],
};

describe('lupin mobile verify', () => {
  it('validates a matrix and prints the normalized defaults and W3C capabilities', async () => {
    const dir = await withMatrix(MATRIX);
    const result = io(dir);
    expect(
      await run(['mobile', 'verify', '--matrix', 'devices.json', '--json'], result.stream),
    ).toBe(EXIT.ok);
    const parsed = JSON.parse(result.out.join('\n')) as {
      valid: boolean;
      matrix: { shards: number; devices: Array<{ realDevice: boolean }> };
      previews: Array<{
        deviceId: string;
        provider: string;
        hubUrl: string;
        capabilities: Record<string, unknown> | null;
      }>;
    };
    expect(parsed.valid).toBe(true);
    expect(parsed.matrix.shards).toBe(1);
    expect(parsed.matrix.devices[0]?.realDevice).toBe(false);
    expect(parsed.previews[0]).toMatchObject({
      deviceId: 'Pixel 8',
      provider: 'browserstack',
      hubUrl: 'https://hub-cloud.browserstack.com/wd/hub',
      capabilities: {
        platformName: 'Android',
        'appium:automationName': 'UiAutomator2',
        'appium:deviceName': 'Pixel 8',
        'appium:platformVersion': '14',
        'appium:app': 'https://cdn.example.com/app.apk',
      },
    });
    expect(parsed.previews[1]?.capabilities).toEqual({
      platformName: 'iOS',
      'appium:automationName': 'XCUITest',
      'appium:deviceName': 'iPhone 15',
      'appium:app': 'https://cdn.example.com/app.apk',
    });
  });

  it('prints a one-line summary without --json, and no capabilities for Maestro', async () => {
    const dir = await withMatrix({ ...MATRIX, framework: 'maestro' });
    const result = io(dir);
    expect(await run(['mobile', 'verify', '--matrix', 'devices.json'], result.stream)).toBe(
      EXIT.ok,
    );
    expect(result.out.join('\n')).toBe('Device matrix valid: 2 device(s), maestro, 1 shard(s).');
    const json = io(dir);
    expect(await run(['mobile', 'verify', '--matrix', 'devices.json', '--json'], json.stream)).toBe(
      EXIT.ok,
    );
    const parsed = JSON.parse(json.out.join('\n')) as {
      previews: Array<{ capabilities: unknown }>;
    };
    expect(parsed.previews[0]?.capabilities).toBeNull();
  });

  it('refuses a duplicate device, a bad provider, a credential URL and a missing matrix', async () => {
    const bad = [
      { ...MATRIX, devices: [MATRIX.devices[0], MATRIX.devices[0]] },
      { ...MATRIX, devices: [{ ...MATRIX.devices[0], provider: 'firebase' }] },
      { ...MATRIX, app: { id: 'a', url: 'https://u:p@example.com/app.apk' } },
      { ...MATRIX, shards: 0 },
      { ...MATRIX, version: 2 },
      { ...MATRIX, devices: [] },
    ];
    for (const value of bad) {
      const dir = await withMatrix(value);
      const result = io(dir);
      expect(await run(['mobile', 'verify', '--matrix', 'devices.json'], result.stream)).toBe(
        EXIT.gateFailed,
      );
      expect(result.err.join('\n')).not.toBe('');
    }
    const missing = io(await withMatrix(MATRIX));
    expect(await run(['mobile', 'verify'], missing.stream)).toBe(EXIT.usage);
    expect(await run(['mobile', 'verify', '--matrix', 'nope.json'], missing.stream)).toBe(
      EXIT.gateFailed,
    );
    expect(await run(['mobile'], missing.stream)).toBe(EXIT.usage);
    expect(await run(['mobile', 'nope'], missing.stream)).toBe(EXIT.usage);
  });

  it('exposes parseMobileMatrix as the pure validator', () => {
    expect(parseMobileMatrix(MATRIX).devices).toHaveLength(2);
    expect(() => parseMobileMatrix({ ...MATRIX, framework: 'nope' })).toThrow(/appium/u);
    for (const provider of ['toString', 'constructor', '__proto__']) {
      expect(() =>
        parseMobileMatrix({
          ...MATRIX,
          devices: [{ ...MATRIX.devices[0], provider }],
        }),
      ).toThrow(/browserstack, saucelabs, lambdatest, kobiton/u);
    }
  });

  it('refuses every malformed matrix field and reports it as a gate failure', async () => {
    const invalid = [
      null,
      { categories: [] },
      { ...MATRIX, app: { id: '' } },
      { ...MATRIX, app: { id: 'a', url: 'not-a-url' } },
      { ...MATRIX, app: { id: 'a', url: 'ftp://example.com/app.apk' } },
      {
        ...MATRIX,
        app: { id: 'a', url: 'http://cdn.example.com/app.apk' },
      },
      { ...MATRIX, devices: 'none' },
      { ...MATRIX, devices: [{ id: 'x', platform: 'windows', provider: 'browserstack' }] },
      { ...MATRIX, devices: [{ id: 'x', platform: 'android' }] },
      {
        ...MATRIX,
        devices: [{ id: 'x', platform: 'android', provider: 'browserstack', realDevice: 'yes' }],
      },
      {
        ...MATRIX,
        devices: [{ id: 'x', platform: 'android', provider: 'browserstack', osVersion: 14 }],
      },
      { ...MATRIX, devices: [{ id: 'x', platform: 'android', provider: 'browserstack', name: 3 }] },
      { ...MATRIX, devices: [MATRIX.devices[0], { ...MATRIX.devices[0], id: 'pixel 8' }] },
      { ...MATRIX, shards: '2' },
      { ...MATRIX, shards: 101 },
      { ...MATRIX, shards: 1.5 },
    ];
    for (const value of invalid) {
      const dir = await withMatrix(value);
      const result = io(dir);
      expect(await run(['mobile', 'verify', '--matrix', 'devices.json'], result.stream)).toBe(
        EXIT.gateFailed,
      );
      expect(result.err.join('\n')).not.toBe('');
    }
    const badJsonDir = await withMatrix(MATRIX);
    await writeFile(path.join(badJsonDir, 'devices.json'), '{');
    const badJson = io(badJsonDir);
    expect(await run(['mobile', 'verify', '--matrix', 'devices.json'], badJson.stream)).toBe(
      EXIT.gateFailed,
    );
    expect(badJson.err.join('\n')).toMatch(/not valid JSON/u);
  });

  it('names a device by its display name and omits platformVersion when absent', async () => {
    const parsed = parseMobileMatrix({
      ...MATRIX,
      devices: [{ id: 'dev-1', name: 'My Phone', platform: 'ios', provider: 'kobiton' }],
    });
    expect(parsed.devices[0]?.name).toBe('My Phone');
    const dir = await withMatrix({
      ...MATRIX,
      devices: [{ id: 'dev-1', name: 'My Phone', platform: 'ios', provider: 'kobiton' }],
    });
    const out = io(dir);
    expect(await run(['mobile', 'verify', '--matrix', 'devices.json', '--json'], out.stream)).toBe(
      EXIT.ok,
    );
    const response = JSON.parse(out.out.join('\n')) as {
      previews: Array<{ capabilities: Record<string, unknown> }>;
    };
    expect(response.previews[0]?.capabilities).toEqual({
      platformName: 'iOS',
      'appium:automationName': 'XCUITest',
      'appium:deviceName': 'My Phone',
      'appium:app': 'https://cdn.example.com/app.apk',
    });
  });
});
