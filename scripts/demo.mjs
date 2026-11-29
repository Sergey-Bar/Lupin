#!/usr/bin/env node
import path from 'node:path';
import { URL } from 'node:url';
import { seedDemo, DEMO_SLUG } from './lib/demo.mjs';

/**
 * Five minutes from a running Lupin to a cockpit with something true in it.
 *
 * `pnpm demo` registers a sample repository under `var/demo/shop`, sends three JUnit reports
 * on one commit, and prints where to look. It talks only to a loopback install, so it works
 * with no account and no network. The token is optional: a solo install accepts the request
 * without one, and an install that asks for a credential reads `LUPIN_TOKEN` or
 * `LUPIN_INSTALLATION_KEY`.
 */
/**
 * @param {string} name
 * @param {string | undefined} fallback
 * @returns {string | undefined}
 */
function argument(name, fallback) {
  const flag = process.argv.indexOf(`--${name}`);
  if (flag !== -1 && process.argv[flag + 1] !== undefined) return process.argv[flag + 1];
  const inline = process.argv.find((value) => value.startsWith(`--${name}=`));
  if (inline !== undefined) return inline.slice(name.length + 3);
  return fallback;
}

const api = argument('url', process.env['LUPIN_URL']) ?? 'http://127.0.0.1:3000';
const web =
  argument(
    'web',
    process.env['LUPIN_WEB_URL'] ?? (new URL(api).port === '8080' ? api : 'http://127.0.0.1:5173'),
  ) ?? 'http://127.0.0.1:5173';
const token =
  argument('token', process.env['LUPIN_TOKEN'] ?? process.env['LUPIN_INSTALLATION_KEY']) ?? '';

const headers = token === '' ? {} : { authorization: `Bearer ${token}` };
/** @type {typeof fetch} */
const fetchImpl = (url, init = {}) =>
  fetch(url, { ...init, headers: { ...headers, ...(init.headers ?? {}) }, redirect: 'error' });

try {
  const result = await seedDemo({
    fetchImpl,
    baseUrl: api,
    repoPath: path.resolve(process.cwd(), 'var', 'demo', 'shop'),
    log: (line) => console.log(`demo: ${line}`),
  });
  console.log('');
  console.log('The cockpit now holds three runs of Demo Shop on one commit:');
  console.log('  · two passed and one failed, so Home has a verdict;');
  console.log('  · the payment test failed once and passed twice, so it reads flaky.');
  console.log('');
  console.log(`Open ${new URL(result.webPath, web).href}`);
  console.log(`The project is "${DEMO_SLUG}" (${result.projectId}).`);
} catch (error) {
  console.error(`demo: ${error instanceof Error ? error.message : String(error)}`);
  console.error('Start Lupin first (pnpm dev, or ./start.sh), then run pnpm demo again.');
  process.exitCode = 1;
}
