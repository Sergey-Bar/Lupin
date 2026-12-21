import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { evaluateImpactCorpus, selectTests, type ImpactCorpus } from './impact.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const corpus = JSON.parse(
  readFileSync(
    path.resolve(here, '..', '..', '..', 'docs', 'quality', 'impact-precision.json'),
    'utf8',
  ),
) as ImpactCorpus;

describe('predictive impact precision', () => {
  it('meets the recorded corpus targets and lists the missed failure for review', () => {
    const result = evaluateImpactCorpus(corpus);
    expect(result.precision).toBeGreaterThanOrEqual(corpus.targets.precision);
    expect(result.recall).toBeGreaterThanOrEqual(corpus.targets.recall);
    expect(result.unexpected).toEqual([]);
    expect(result.missed).toEqual([
      { scenario: 'unnamed-test-missed', test: 'tests/formatting.spec.ts' },
    ]);
    expect(result.review[0]).toMatch(/Missed tests\/formatting\.spec\.ts/u);
  });

  it('counts a predicted test that did not fail against precision', () => {
    const synthetic: ImpactCorpus = {
      version: 1,
      targets: { precision: 1, recall: 1 },
      scenarios: [
        {
          id: 'extra-test',
          changed: ['src/cart.ts'],
          tracked: ['src/cart.test.ts', 'src/order.test.ts'],
          failed: ['src/cart.test.ts'],
        },
      ],
    };
    const result = evaluateImpactCorpus(synthetic, () => ({
      version: 'impact/1',
      runAll: null,
      tests: [
        { path: 'src/cart.test.ts', reason: 'named', source: 'src/cart.ts' },
        { path: 'src/order.test.ts', reason: 'named', source: 'src/cart.ts' },
      ],
      untested: [],
      changedFiles: 1,
    }));
    expect(result.precision).toBe(0.5);
    expect(result.unexpected).toEqual([{ scenario: 'extra-test', test: 'src/order.test.ts' }]);
  });

  it('treats a run-everything answer as predicting every tracked test', () => {
    const changed = ['package.json'];
    const tracked = ['src/a.test.ts', 'src/b.test.ts'];
    expect(selectTests(changed, tracked).runAll).not.toBeNull();
    const result = evaluateImpactCorpus({
      version: 1,
      targets: { precision: 0.5, recall: 1 },
      scenarios: [{ id: 'manifest', changed, tracked, failed: ['src/a.test.ts', 'src/b.test.ts'] }],
    });
    expect(result.recall).toBe(1);
    expect(result.predicted).toBe(2);
  });
});
