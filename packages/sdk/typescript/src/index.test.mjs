import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LupinApiError, LupinClient } from './index.ts';

const fetchReturning =
  (status, body, seen = []) =>
  async (url, init) => {
    seen.push({ url, init });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    };
  };

test('listRuns builds the query, sends the bearer token and returns the typed list', async () => {
  const seen = [];
  const client = new LupinClient({
    baseUrl: 'https://lupin.example/',
    token: 'lupin_test',
    fetchImpl: fetchReturning(200, { runs: [{ id: 'r1', status: 'passed' }] }, seen),
  });
  const runs = await client.listRuns(2);
  assert.equal(runs.runs[0].id, 'r1');
  assert.equal(seen[0].url, 'https://lupin.example/api/v1/runs?limit=2');
  assert.equal(seen[0].init.headers.authorization, 'Bearer lupin_test');
});

test('a 404 maps to LupinApiError with the API code and status', async () => {
  const client = new LupinClient({
    baseUrl: 'https://lupin.example',
    fetchImpl: fetchReturning(404, {
      error: { code: 'NOT_FOUND', message: 'No such run' },
    }),
  });
  await assert.rejects(
    () => client.getRun('missing'),
    (error) =>
      error instanceof LupinApiError &&
      error.status === 404 &&
      error.code === 'NOT_FOUND' &&
      error.message === 'No such run',
  );
});

test('ask posts a question and parses citations', async () => {
  const seen = [];
  const client = new LupinClient({
    baseUrl: 'https://lupin.example',
    fetchImpl: fetchReturning(
      200,
      { source: 'rules', answer: '1 failed', citations: [{ kind: 'run', id: 'r1' }], links: [] },
      seen,
    ),
  });
  const answer = await client.ask('what failed?');
  assert.equal(answer.citations[0].id, 'r1');
  assert.equal(seen[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(seen[0].init.body), { question: 'what failed?' });
});
