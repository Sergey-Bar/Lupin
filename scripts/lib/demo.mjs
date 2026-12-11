import { URL, URLSearchParams } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * The demo's data, and the seed that sends it.
 *
 * This is the five-minute path: one project, three test reports on one commit, and a
 * failure that comes and goes. It is deliberately small and offline — loopback only, no
 * account, no outbound request — because the first thing a reader judges is whether the
 * product shows them something true before it asks them for anything.
 *
 * The reports are JUnit because every runner can write it, and because the reporter already
 * parses it. Three runs on one commit make two facts visible that a single green run cannot:
 * one test failed, and it is flaky rather than broken.
 */
export const DEMO_SLUG = 'lupin-demo';
export const DEMO_COMMIT = 'de30001a';
export const DEMO_BRANCH = 'main';

/** The folder the demo registers. Its files are what the detector reads. */
export const DEMO_FILES = {
  'package.json': `${JSON.stringify(
    {
      name: 'demo-shop',
      private: true,
      scripts: { test: 'vitest run' },
      devDependencies: { vitest: '^4.1.5' },
    },
    null,
    2,
  )}\n`,
  'README.md': '# Demo Shop\n\nA sample repository Lupin scans in the five-minute demo.\n',
};

/**
 * One JUnit report: three tests, with `failing` deciding whether the payment test failed.
 *
 * @param {string} startedAt
 * @param {boolean} failing
 * @returns {string}
 */
export function junitReport(startedAt, failing) {
  const payment = failing
    ? '<failure message="expected 4200, received 4100">AssertionError: expected 4200, received 4100\n    at cart.test.ts:42:9</failure>'
    : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="demo" tests="3" failures="${failing ? '1' : '0'}" time="1.4" timestamp="${startedAt}">
  <testsuite name="shop" tests="3" failures="${failing ? '1' : '0'}">
    <testcase classname="shop.cart" name="adds two items" time="0.1"/>
    <testcase classname="shop.payment" name="applies the welcome discount" time="0.6">${payment}</testcase>
    <testcase classname="shop.checkout" name="clears the cart" time="0.7"/>
  </testsuite>
</testsuites>
`;
}

/**
 * The three reports, oldest first: pass, fail, pass on the same commit.
 *
 * @param {Date} now
 * @returns {Array<{ startedAt: string; xml: string }>}
 */
export function demoReports(now) {
  return [false, true, false].map((failing, index) => {
    const startedAt = new Date(now.getTime() - (3 - index) * 3_600_000).toISOString();
    return { startedAt, xml: junitReport(startedAt, failing) };
  });
}

/** Only a loopback address: the demo is local and does not carry a credential anywhere else.
 * @param {string} baseUrl
 * @returns {URL}
 */
export function assertLoopback(baseUrl) {
  const url = new URL(baseUrl);
  const loopback = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(url.hostname);
  if (!loopback) throw new Error(`The demo seeds only a loopback install, not ${url.origin}.`);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('The demo needs an http:// or https:// address.');
  }
  return url;
}

/**
 * @param {Response} response
 */
async function jsonOrText(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * @typedef {{
 *   fetchImpl: typeof fetch;
 *   baseUrl: string;
 *   repoPath: string;
 *   now?: Date;
 *   log?: (line: string) => void;
 * }} SeedDemoOptions
 */

/**
 * Ensure the demo folder exists, register it, and send the three reports.
 *
 * Idempotent by slug: a second run reuses the project and adds three more runs, which is
 * what makes the history deeper rather than a duplicate card in the registry.
 *
 * @param {SeedDemoOptions} options
 */
export async function seedDemo({
  fetchImpl,
  baseUrl,
  repoPath,
  now = new Date(),
  log = () => undefined,
}) {
  const base = assertLoopback(baseUrl);
  await mkdir(repoPath, { recursive: true });
  for (const [name, content] of Object.entries(DEMO_FILES)) {
    await writeFile(path.join(repoPath, name), content);
  }

  /**
   * @param {string} pathname
   * @param {RequestInit} [init]
   */
  const call = async (pathname, init = {}) => {
    const response = await fetchImpl(new URL(pathname, base), init);
    const body = await jsonOrText(response);
    return { response, body };
  };

  const created = await call('/api/v1/projects', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Demo Shop', slug: DEMO_SLUG, repoPath }),
  });
  let projectId = created.response.ok ? created.body?.project?.id : undefined;
  if (projectId === undefined) {
    // A second demo: find the project this slug already names, rather than failing on the
    // unique index.
    const listed = await call('/api/v1/projects');
    const projects = /** @type {Array<{ id?: string; slug?: string }>} */ (
      Array.isArray(listed.body?.projects) ? listed.body.projects : []
    );
    projectId = projects.find((project) => project.slug === DEMO_SLUG)?.id;
  }
  if (typeof projectId !== 'string' || projectId === '') {
    throw new Error(
      `Could not register the demo project: ${JSON.stringify(created.body).slice(0, 300)}`,
    );
  }

  const reports = demoReports(now);
  for (const [index, report] of reports.entries()) {
    const query = new URLSearchParams({
      format: 'junit',
      branch: DEMO_BRANCH,
      commit: DEMO_COMMIT,
      startedAt: report.startedAt,
    });
    const uploaded = await call(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tests/reports?${query}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: report.xml,
      },
    );
    if (!uploaded.response.ok) {
      throw new Error(
        `Report ${String(index + 1)} was refused: ${JSON.stringify(uploaded.body).slice(0, 300)}`,
      );
    }
    log(`sent report ${String(index + 1)} of ${String(reports.length)}`);
  }

  return { projectId, webPath: '/dashboard/now' };
}
