import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseOptions } from './args.js';
import type { Io } from './commands.js';
import { CliError, EXIT, usage, type ExitCode } from './errors.js';

/**
 * `lupin mobile verify --matrix <file> [--json]`
 *
 * Offline validation of a device matrix (plan 11.0 P4), mirroring the contract the API's
 * `POST /api/v1/mobile/matrix/validate` parses: version 1, one framework, the app under test,
 * one or more supported devices and the device cloud each device runs on. For Appium devices
 * it also prints the W3C capabilities the provider's hub expects. It makes no network call and
 * needs no provider credential; a real device session is still a runner's job.
 */
const PROVIDERS: Readonly<Record<string, { hubUrl: string; name: string }>> = {
  browserstack: { name: 'BrowserStack', hubUrl: 'https://hub-cloud.browserstack.com/wd/hub' },
  saucelabs: {
    name: 'Sauce Labs',
    hubUrl: 'https://ondemand.us-west-1.saucelabs.com/wd/hub',
  },
  lambdatest: { name: 'LambdaTest', hubUrl: 'https://mobile-hub.lambdatest.com/wd/hub' },
  kobiton: { name: 'Kobiton', hubUrl: 'https://api.kobiton.com/wd/hub' },
};
const FRAMEWORKS = ['appium', 'maestro', 'detox'] as const;
const PLATFORMS = ['android', 'ios'] as const;

interface Device {
  id: string;
  platform: 'android' | 'ios';
  osVersion?: string;
  name?: string;
  realDevice: boolean;
  provider: keyof typeof PROVIDERS;
}

interface Matrix {
  version: 1;
  framework: (typeof FRAMEWORKS)[number];
  app: { id: string; url?: string };
  devices: Device[];
  shards: number;
}

function refuse(message: string): never {
  throw new CliError(message, EXIT.gateFailed);
}

function recordOf(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    refuse(`${what} must be a JSON object`);
  }
  return value as Record<string, unknown>;
}

function textOf(
  record: Record<string, unknown>,
  key: string,
  what: string,
  maxLength: number,
): string {
  const value = record[key];
  if (typeof value !== 'string' || value.trim() === '' || value.trim().length > maxLength) {
    refuse(`${what} needs a non-empty ${key} of at most ${String(maxLength)} characters`);
  }
  return value.trim();
}

function optionalTextOf(
  record: Record<string, unknown>,
  key: string,
  what: string,
  maxLength: number,
): string | undefined {
  if (record[key] === undefined) return undefined;
  return textOf(record, key, what, maxLength);
}

function appOf(value: unknown): Matrix['app'] {
  const record = recordOf(value, 'matrix.app');
  const app: Matrix['app'] = { id: textOf(record, 'id', 'matrix.app', 200) };
  if (record['url'] !== undefined) {
    const url = textOf(record, 'url', 'matrix.app', 2_000);
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      refuse('matrix.app.url must be an http(s) URL');
    }
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      parsed.username !== '' ||
      parsed.password !== ''
    ) {
      refuse('matrix.app.url must be an http(s) URL without credentials');
    }
    app.url = url;
  }
  return app;
}

function deviceOf(value: unknown, index: number): Device {
  const what = `matrix.devices[${String(index)}]`;
  const record = recordOf(value, what);
  const platform = textOf(record, 'platform', what, 20);
  if (!(PLATFORMS as readonly string[]).includes(platform)) {
    refuse(`${what}.platform must be android or ios`);
  }
  const provider = textOf(record, 'provider', what, 40);
  if (!(provider in PROVIDERS)) {
    refuse(`${what}.provider must be one of ${Object.keys(PROVIDERS).join(', ')}`);
  }
  const realDevice = record['realDevice'];
  if (realDevice !== undefined && typeof realDevice !== 'boolean') {
    refuse(`${what}.realDevice must be a boolean`);
  }
  const device: Device = {
    id: textOf(record, 'id', what, 120),
    platform: platform as Device['platform'],
    realDevice: realDevice === true,
    provider: provider as Device['provider'],
  };
  const osVersion = optionalTextOf(record, 'osVersion', what, 40);
  if (osVersion !== undefined) device.osVersion = osVersion;
  const name = optionalTextOf(record, 'name', what, 120);
  if (name !== undefined) device.name = name;
  return device;
}

function shardsOf(value: unknown): number {
  if (value === undefined) return 1;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 100) {
    refuse('matrix.shards must be an integer from 1 to 100');
  }
  return value;
}

function devicesOf(value: unknown): Device[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 100) {
    refuse('matrix.devices must list between 1 and 100 devices');
  }
  const devices = value.map((entry, index) => deviceOf(entry, index));
  const seen = new Set<string>();
  for (const device of devices) {
    const key = `${device.provider}:${device.platform}:${device.id.toLowerCase()}`;
    if (seen.has(key)) {
      refuse(`Duplicate device ${device.id} for ${device.provider}/${device.platform}`);
    }
    seen.add(key);
  }
  return devices;
}

export function parseMobileMatrix(value: unknown): Matrix {
  const record = recordOf(value, 'matrix');
  if (record['version'] !== 1) refuse('matrix.version must be 1');
  const framework = textOf(record, 'framework', 'matrix', 20);
  if (!(FRAMEWORKS as readonly string[]).includes(framework)) {
    refuse('matrix.framework must be appium, maestro or detox');
  }
  return {
    version: 1,
    framework: framework as Matrix['framework'],
    app: appOf(record['app']),
    devices: devicesOf(record['devices']),
    shards: shardsOf(record['shards']),
  };
}

/** The W3C `alwaysMatch` capabilities for an Appium device, or `null` for other frameworks. */
export function capabilitiesFor(matrix: Matrix, device: Device): Record<string, unknown> | null {
  if (matrix.framework !== 'appium') return null;
  const android = device.platform === 'android';
  const capabilities: Record<string, unknown> = {
    platformName: android ? 'Android' : 'iOS',
    'appium:automationName': android ? 'UiAutomator2' : 'XCUITest',
    'appium:deviceName': device.name ?? device.id,
    'appium:app': matrix.app.url ?? matrix.app.id,
  };
  if (device.osVersion !== undefined) capabilities['appium:platformVersion'] = device.osVersion;
  return capabilities;
}

async function verify(argv: readonly string[], io: Io): Promise<ExitCode> {
  const parsed = parseOptions(argv, { values: ['matrix'], switches: ['json'] });
  const file = parsed.values.get('matrix');
  if (file === undefined || file.trim() === '') throw usage('mobile verify needs --matrix <file>');
  const filePath = path.resolve(io.cwd, file);
  let raw: string;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch (error) {
    throw new CliError(
      `Could not read ${file}: ${error instanceof Error ? error.message : String(error)}`,
      EXIT.gateFailed,
    );
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw) as unknown;
  } catch {
    refuse(`${file} is not valid JSON`);
  }
  const matrix = parseMobileMatrix(parsedJson);
  const previews = matrix.devices.map((device) => ({
    deviceId: device.id,
    provider: device.provider,
    hubUrl: PROVIDERS[device.provider]?.hubUrl,
    capabilities: capabilitiesFor(matrix, device),
  }));
  if (parsed.switches.has('json')) {
    io.out(JSON.stringify({ valid: true, matrix, previews }, null, 2));
  } else {
    io.out(
      `Device matrix valid: ${String(matrix.devices.length)} device(s), ${matrix.framework}, ${String(matrix.shards)} shard(s).`,
    );
  }
  return EXIT.ok;
}

export async function mobile(argv: readonly string[], io: Io): Promise<ExitCode> {
  const [subcommand, ...rest] = argv;
  if (subcommand === 'verify') return verify(rest, io);
  if (subcommand === undefined) throw usage('mobile needs a subcommand: verify');
  throw usage(`Unknown mobile subcommand: ${subcommand}`);
}
