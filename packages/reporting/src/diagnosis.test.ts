import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  diagnoseFailure,
  evaluateDiagnosisCorpus,
  scoreDiagnosis,
  type DiagnosisCorpus,
} from './diagnosis.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const corpus = JSON.parse(
  readFileSync(
    path.resolve(here, '..', '..', '..', 'docs', 'quality', 'diagnosis-corpus.json'),
    'utf8',
  ),
) as DiagnosisCorpus;

describe('failure diagnosis', () => {
  it('cites the phrase that decided the cause', () => {
    const diagnosis = diagnoseFailure({ message: 'request failed with status 401' });
    expect(diagnosis).toEqual({ cause: 'auth', cited: '401' });
    expect(diagnoseFailure({ message: 'all good' })).toEqual({ cause: 'unknown', cited: '' });
  });

  it('meets the corpus precision and recall targets', () => {
    const result = evaluateDiagnosisCorpus(corpus);
    expect(result.wrong).toEqual([]);
    expect(result.precision).toBeGreaterThanOrEqual(corpus.targets.precision);
    expect(result.recall).toBeGreaterThanOrEqual(corpus.targets.recall);
    expect(result.correct).toBe(corpus.cases.length);
  });

  it('scores a wrong prediction as one false positive and one false negative', () => {
    const cases = [
      { id: 'a', message: 'x', cause: 'database' as const },
      { id: 'b', message: 'y', cause: 'auth' as const },
    ];
    const result = scoreDiagnosis(cases, (item) =>
      item.id === 'a' ? { cause: 'database', cited: 'db' } : { cause: 'timeout', cited: 'time' },
    );
    expect(result).toMatchObject({ correct: 1, total: 2, precision: 0.5, recall: 0.5 });
    expect(result.wrong).toEqual([{ id: 'b', expected: 'auth', got: 'timeout', cited: 'time' }]);
  });

  it('fails the gate test when a corpus target is unreachable', () => {
    const pessimistic: DiagnosisCorpus = {
      ...corpus,
      targets: { precision: 1, recall: 1 },
      cases: [...corpus.cases, { id: 'extra', message: 'nothing recognisable', cause: 'timeout' }],
    };
    const result = evaluateDiagnosisCorpus(pessimistic);
    expect(result.recall).toBeLessThan(pessimistic.targets.recall);
  });

  it('scores unknown predictions and empty corpora without dividing by zero', () => {
    const unknownPrediction = scoreDiagnosis(
      [
        { id: 'known', message: 'x', cause: 'auth' },
        { id: 'u', message: 'y', cause: 'unknown' },
      ],
      (item) =>
        item.id === 'known' ? { cause: 'unknown', cited: '' } : { cause: 'auth', cited: '401' },
    );
    expect(unknownPrediction).toMatchObject({ correct: 0, total: 2 });
    expect(unknownPrediction.wrong).toHaveLength(2);

    const allUnknown = scoreDiagnosis([{ id: 'u', message: 'z', cause: 'unknown' }], () => ({
      cause: 'unknown',
      cited: '',
    }));
    expect(allUnknown).toMatchObject({ correct: 1, precision: 0, recall: 0 });

    const empty = scoreDiagnosis([], () => ({ cause: 'unknown', cited: '' }));
    expect(empty).toMatchObject({ correct: 0, total: 0, precision: 1, recall: 1 });
  });
});
