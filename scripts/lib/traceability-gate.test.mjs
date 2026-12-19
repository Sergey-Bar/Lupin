import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assessTraceability, formatTraceabilityReport } from './traceability-gate.mjs';

const base = {
  requirements: [],
  gaps: { requirementsWithoutCases: [], casesWithoutRequirement: [], casesWithoutResult: [] },
};

describe('the traceability completeness gate', () => {
  it('passes a requirement whose live case has a passing result', () => {
    const result = assessTraceability({
      ...base,
      requirements: [
        {
          id: 'r1',
          title: 'Checkout accepts a card',
          cases: [{ id: 'c1', deleted: false, latestResult: 'passed', automatedTests: [] }],
        },
      ],
    });
    assert.equal(result.ok, true);
    assert.deepEqual(
      result.proven.map((entry) => entry.id),
      ['r1'],
    );
    assert.deepEqual(result.unproven, []);
  });

  it('passes a requirement whose case is linked to an automated test even with no manual result', () => {
    const result = assessTraceability({
      ...base,
      requirements: [
        {
          id: 'r1',
          title: 'Automated only',
          cases: [
            {
              id: 'c1',
              deleted: false,
              latestResult: null,
              automatedTests: ['checkout.spec.ts::ok'],
            },
          ],
        },
      ],
    });
    assert.equal(result.ok, true);
  });

  it('fails a requirement with no live case and names the reason', () => {
    const result = assessTraceability({
      ...base,
      requirements: [
        {
          id: 'r1',
          title: 'Deleted case only',
          cases: [{ id: 'c1', deleted: true, latestResult: 'passed', automatedTests: ['x'] }],
        },
        { id: 'r2', title: 'Empty', cases: [] },
      ],
    });
    assert.equal(result.ok, false);
    assert.deepEqual(
      result.unproven.map((entry) => [entry.id, entry.reason]),
      [
        ['r1', 'no live case is linked'],
        ['r2', 'no live case is linked'],
      ],
    );
  });

  it('fails a requirement whose cases have neither a passed result nor an automated test', () => {
    const result = assessTraceability({
      ...base,
      requirements: [
        {
          id: 'r1',
          title: 'Not run',
          cases: [
            { id: 'c1', deleted: false, latestResult: 'failed', automatedTests: [] },
            { id: 'c2', deleted: false, latestResult: null, automatedTests: [] },
          ],
        },
      ],
    });
    assert.equal(result.ok, false);
    assert.equal(result.unproven[0]?.reason, 'no passing result or automated test is linked');
  });

  it('refuses input that is not a traceability matrix', () => {
    assert.throws(() => assessTraceability(null), /JSON object/u);
    assert.throws(() => assessTraceability({}), /requirements array/u);
  });

  it('reports the counts and every unproven requirement in its text form', () => {
    const result = assessTraceability({
      requirements: [
        {
          id: 'r1',
          title: 'Proven',
          cases: [{ id: 'c1', deleted: false, latestResult: 'passed' }],
        },
        { id: 'r2', title: 'Gap', cases: [] },
      ],
      gaps: {
        requirementsWithoutCases: ['r2'],
        casesWithoutRequirement: [],
        casesWithoutResult: [],
      },
    });
    const report = formatTraceabilityReport(result);
    assert.match(report, /1 of 2 requirement\(s\) proven/u);
    assert.match(report, /UNPROVEN r2 \(Gap\): no live case is linked/u);
    assert.match(report, /1 requirement\(s\) without cases/u);
  });
});
