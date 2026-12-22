#!/usr/bin/env node
/**
 * Runs the TypeScript, Python, Go and Java SDK conformance suites against the same API
 * contract. Each language descriptor in `packages/sdk/*-package.json` owns its `packageDir`,
 * `test` command and required executables; this script reads those descriptors rather than
 * keeping a second list. A missing toolchain is a failure, never a pass: CI installs all
 * four, and `--list` prints the plan without executing it for documentation and tests.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, '..');

/**
 * @typedef {object} SdkDescriptor
 * @property {string} name
 * @property {string} version
 * @property {string} packageDir
 * @property {string} test
 * @property {string[]} requiredTools
 */

/**
 * @typedef {object} SdkPlanEntry
 * @property {string} file
 * @property {string} name
 * @property {string} version
 * @property {string} packageDir
 * @property {string} command
 * @property {string[]} requiredTools
 */

/**
 * @param {string} root
 * @returns {SdkPlanEntry[]}
 */
export function sdkPlan(root = REPO_ROOT) {
  const sdkRoot = path.join(root, 'packages', 'sdk');
  const descriptors = readdirSync(sdkRoot)
    .filter((name) => name.endsWith('-package.json'))
    .sort();
  if (descriptors.length === 0) {
    throw new Error(`no SDK descriptors found in ${sdkRoot}`);
  }
  return descriptors.map((file) => {
    const parsed = /** @type {Partial<SdkDescriptor>} */ (
      JSON.parse(readFileSync(path.join(sdkRoot, file), 'utf8'))
    );
    if (
      typeof parsed.name !== 'string' ||
      typeof parsed.version !== 'string' ||
      typeof parsed.packageDir !== 'string' ||
      typeof parsed.test !== 'string' ||
      parsed.test.trim() === '' ||
      !Array.isArray(parsed.requiredTools) ||
      parsed.requiredTools.some((tool) => typeof tool !== 'string' || tool === '')
    ) {
      throw new Error(
        `SDK descriptor ${file} needs name, version, packageDir, test and requiredTools`,
      );
    }
    const packageDir = path.join(root, parsed.packageDir);
    if (!existsSync(packageDir)) {
      throw new Error(`SDK descriptor ${file} names missing directory ${parsed.packageDir}`);
    }
    return {
      file,
      name: parsed.name,
      version: parsed.version,
      packageDir,
      command: parsed.test,
      requiredTools: [...parsed.requiredTools],
    };
  });
}

/**
 * @param {string} tool
 * @returns {boolean}
 */
function executableOnPath(tool) {
  const probe = spawnSync(process.platform === 'win32' ? 'where' : 'which', [tool], {
    stdio: 'ignore',
    shell: false,
  });
  return probe.status === 0;
}

/**
 * @param {SdkPlanEntry[]} plan
 * @returns {string[]}
 */
export function missingToolchains(plan) {
  const required = new Set(plan.flatMap((entry) => entry.requiredTools));
  return [...required].filter((tool) => !executableOnPath(tool)).sort();
}

/**
 * @param {string[]} args
 * @returns {number}
 */
function main(args) {
  const plan = sdkPlan();
  if (args.includes('--list')) {
    for (const entry of plan) {
      process.stdout.write(
        `${entry.name}@${entry.version}: (cd ${path.relative(REPO_ROOT, entry.packageDir) || '.'} && ${entry.command})\n`,
      );
    }
    return 0;
  }
  const missing = missingToolchains(plan);
  if (missing.length > 0) {
    process.stderr.write(
      `SDK conformance needs ${missing.join(', ')} on PATH; a missing toolchain is not a pass.\n`,
    );
    return 1;
  }
  for (const entry of plan) {
    process.stdout.write(`\n=== ${entry.name}@${entry.version} ===\n`);
    const result = spawnSync(entry.command, {
      cwd: entry.packageDir,
      shell: true,
      stdio: 'inherit',
    });
    if (result.status !== 0) {
      process.stderr.write(
        `SDK conformance failed for ${entry.name} (status ${String(result.status)})\n`,
      );
      return result.status ?? 1;
    }
  }
  process.stdout.write(`\nSDK conformance passed for ${String(plan.length)} languages.\n`);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
