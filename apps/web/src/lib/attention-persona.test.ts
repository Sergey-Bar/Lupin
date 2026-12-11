import { describe, expect, it } from 'vitest';
import type { Run } from './api.js';
import {
  personaAttention,
  rankAttention,
  runsNeedingYou,
  type AttentionItem,
} from './attention.js';

const NOW = new Date('2026-12-10T12:00:00Z');

function run(overrides: Partial<Run> & { id: string }): Run {
  return {
    branch: 'main',
    suite: 'e2e',
    testType: 'browser',
    outcome: 'failed',
    phase: 'finished',
    createdAt: '2026-12-09T09:00:00.000Z',
    startedAt: '2026-12-09T09:00:00.000Z',
    completedAt: '2026-12-09T09:05:00.000Z',
    summary: { failed: 1 },
    tests: [],
    ...overrides,
  } as unknown as Run;
}

function item(id: string, severity: AttentionItem['severity'] = 'bad'): AttentionItem {
  return {
    id,
    severity,
    title: id,
    detail: '',
    action: { label: 'Open', to: '/x' },
    at: '2026-12-10T10:00:00.000Z',
  };
}

describe('the attention ranking', () => {
  it('classifies runs once, so the page and the sidebar count cannot disagree', () => {
    const runs = [
      run({ id: 'old-red', createdAt: '2026-12-09T09:00:00.000Z' }),
      // A later pass on the same branch hides the older red run for both readers.
      run({ id: 'new-green', outcome: 'passed', createdAt: '2026-12-10T09:00:00.000Z' }),
      run({
        id: 'stuck',
        branch: 'dev',
        phase: 'running',
        outcome: null,
        startedAt: '2026-12-10T09:00:00.000Z',
        completedAt: null,
      }),
    ];
    const page = rankAttention({ runs, portfolio: null, deliveries: [], now: NOW });
    const pageRuns = page.items.filter((entry) => entry.id.startsWith('run-'));
    const { red, stuck } = runsNeedingYou(runs, NOW);

    expect(pageRuns).toHaveLength(red.length + stuck.length);
    expect(pageRuns.map((entry) => entry.id).sort()).toEqual(
      [
        ...red.map((entry) => `run-failed-${entry.id}`),
        ...stuck.map((entry) => `run-stuck-${entry.id}`),
      ].sort(),
    );
  });

  it('orders by severity first and the persona prefixes second, without changing the list', () => {
    const items = [
      item('run-failed-1'),
      item('health-p1'),
      item('pull-7'),
      item('health-p2', 'caution'),
    ];
    const ordered = personaAttention(['pull-', 'health-'], items);
    expect(ordered.map((entry) => entry.id)).toEqual([
      'pull-7',
      'health-p1',
      'run-failed-1',
      'health-p2',
    ]);
    expect(ordered).toHaveLength(items.length);
    expect(new Set(ordered)).toEqual(new Set(items));
  });
});
