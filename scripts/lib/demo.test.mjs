import { URL } from 'node:url';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DEMO_COMMIT, DEMO_SLUG, assertLoopback, demoReports, seedDemo } from './demo.mjs';

/**
 * A tiny stand-in for the API: it records the requests and answers the two shapes the seed
 * reads.
 *
 * @param {import('node:test').TestContext} t
 * @param {{ projectExists?: boolean }} [options]
 */
async function stub(t, { projectExists = false } = {}) {
  /** @type {Array<{ method?: string; url?: string; contentType?: string; body: string }>} */
  const requests = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk;
    });
    request.on('end', () => {
      requests.push({
        method: request.method,
        url: request.url,
        contentType: request.headers['content-type'],
        body,
      });
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      if (request.method === 'POST' && url.pathname === '/api/v1/projects') {
        if (projectExists) {
          response.writeHead(409, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ error: { code: 'CONFLICT' } }));
          return;
        }
        response.writeHead(201, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ project: { id: 'p-1' }, commands: [] }));
        return;
      }
      if (request.method === 'GET' && url.pathname === '/api/v1/projects') {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ projects: [{ id: 'p-9', slug: DEMO_SLUG }] }));
        return;
      }
      if (
        request.method === 'POST' &&
        /^\/api\/v1\/projects\/[^/]+\/tests\/reports$/u.test(url.pathname)
      ) {
        response.writeHead(201, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ runId: `run-${String(requests.length)}` }));
        return;
      }
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end('{}');
    });
  });
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(undefined));
  });
  t.after(() => server.close());
  const address = /** @type {import('node:net').AddressInfo} */ (server.address());
  return { requests, baseUrl: `http://127.0.0.1:${String(address.port)}` };
}

test('the demo registers one project and sends three JUnit runs on one commit', async (t) => {
  const { requests, baseUrl } = await stub(t);
  const repoPath = await mkdtemp(path.join(os.tmpdir(), 'lupin-demo-'));
  const result = await seedDemo({ fetchImpl: fetch, baseUrl, repoPath, now: new Date() });

  assert.equal(result.projectId, 'p-1');
  const registration = requests.find((request) => (request.url ?? '') === '/api/v1/projects');
  const body = JSON.parse(registration?.body ?? '{}');
  assert.equal(body.slug, DEMO_SLUG);
  assert.equal(body.repoPath, repoPath);

  const uploads = requests.filter((request) => (request.url ?? '').includes('/tests/reports'));
  assert.equal(uploads.length, 3);
  for (const upload of uploads) {
    const url = new URL(upload.url ?? '', baseUrl);
    assert.equal(url.searchParams.get('format'), 'junit');
    assert.equal(url.searchParams.get('commit'), DEMO_COMMIT);
    assert.equal(upload.contentType, 'application/octet-stream');
  }
  // Exactly one report fails, so the cockpit has a failure and a flake rather than all green.
  assert.equal(uploads.filter((upload) => upload.body.includes('<failure')).length, 1);
  // The files the detector reads are on disk.
  assert.match(await readFile(path.join(repoPath, 'package.json'), 'utf8'), /vitest/u);
});

test('the demo commit is one the report upload accepts', () => {
  // Mirrors TestReportQuerySchema.commit, packages/shared-contracts/src/schemas/test-reports.ts:44
  // (not importable from a script). The stub above has no validator, so only this catches it.
  assert.match(DEMO_COMMIT, /^[0-9a-f]{7,64}$/iu);
});

test('a second demo reuses the project the slug already names', async (t) => {
  const { requests, baseUrl } = await stub(t, { projectExists: true });
  const repoPath = await mkdtemp(path.join(os.tmpdir(), 'lupin-demo-'));
  const result = await seedDemo({ fetchImpl: fetch, baseUrl, repoPath, now: new Date() });
  assert.equal(result.projectId, 'p-9');
  assert.ok(
    requests.some(
      (request) => request.method === 'GET' && (request.url ?? '') === '/api/v1/projects',
    ),
  );
});

test('three reports are a pass, a failure and a pass, oldest first', () => {
  const reports = demoReports(new Date('2026-11-29T12:00:00.000Z'));
  assert.equal(reports.length, 3);
  assert.equal(reports.filter((report) => report.xml.includes('<failure')).length, 1);
  assert.ok(reports[0].startedAt < reports[1].startedAt);
  assert.ok(reports[1].startedAt < reports[2].startedAt);
});

test('the demo refuses a non-loopback install before it sends anything', () => {
  assert.throws(() => assertLoopback('https://lupin.example.com'), /loopback/u);
  assert.doesNotThrow(() => assertLoopback('http://127.0.0.1:3000'));
  assert.doesNotThrow(() => assertLoopback('http://localhost:3000'));
});

test('the demo commit is a hex sha the upload routes accept', () => {
  // The API refuses a commit outside /^[0-9a-f]{7,64}$/i, so a non-hex id made every demo upload fail.
  assert.match(DEMO_COMMIT, /^[0-9a-f]{7,64}$/iu);
});
