import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chartProblems } from '../helm-verify.mjs';

test('the resource check names the missing Deployment, HPA and PDB', () => {
  const problems = chartProblems('', { mode: 'full' });
  assert.ok(problems.some((problem) => problem.includes('missing Deployment lupin-api')));
  assert.ok(
    problems.some((problem) => problem.includes('missing HorizontalPodAutoscaler lupin-worker')),
  );
  assert.ok(problems.some((problem) => problem.includes('missing PodDisruptionBudget lupin-web')));
  assert.ok(problems.some((problem) => problem.includes('missing CronJob lupin-backup')));
});

test('an inline secret value and a missing secretKeyRef are both findings', () => {
  const problems = chartProblems(
    'kind: Deployment\n  name: lupin-api\n        - name: DATABASE_URL\n          value: postgres://plain\n',
    { mode: 'full' },
  );
  assert.ok(
    problems.some((problem) => /DATABASE_URL is rendered as an inline value/u.test(problem)),
  );
  assert.ok(
    problems.some((problem) => /does not read COOKIE_SECRET from secretKeyRef/u.test(problem)),
  );
});

test('a digest check refuses a tag-only image and accepts repository@sha256', () => {
  const tagged = chartProblems('      image: ghcr.io/sergey-bar/lupin-api:6.0.0\n', {
    mode: 'digests',
  });
  assert.equal(tagged.length, 1);
  assert.match(tagged[0] ?? '', /not digest-pinned/u);
  const pinned = chartProblems(
    `      image: ghcr.io/sergey-bar/lupin-api@sha256:${'a'.repeat(64)}\n`,
    { mode: 'digests' },
  );
  assert.deepEqual(pinned, []);
});

test('a minimal render that still contains an Ingress is refused', () => {
  const problems = chartProblems(
    'kind: Ingress\n  name: lupin\nkind: Deployment\nkind: Deployment\nkind: Deployment\nkind: Service\nkind: Service\n',
    { mode: 'minimal' },
  );
  assert.ok(problems.some((problem) => problem.includes('disabled optional resource')));
});

test('a backup schedule without pg_dump or pruning is refused', () => {
  const problems = chartProblems('kind: Deployment\n', {
    mode: 'full',
    schedule: '*/5 * * * *',
    retentionDays: 7,
  });
  assert.ok(problems.some((problem) => problem.includes('backup schedule was not rendered')));
  assert.ok(problems.some((problem) => problem.includes('does not dump the database')));
  assert.ok(problems.some((problem) => problem.includes('does not prune old dumps')));
});
