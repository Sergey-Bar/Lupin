import { describe, expect, it } from 'vitest';
import { RecipeRecordingSchema, type RecipeRecording } from './recipe-recording.js';

const digest = `sha256:${'a'.repeat(64)}`;

function recording(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    recipeId: 'playwright',
    recordedAt: '2026-12-12T11:39:25.000Z',
    host: { platform: 'win32', arch: 'x64', docker: '29.9.2' },
    image: `mcr.microsoft.com/playwright@sha256:${'b'.repeat(64)}`,
    version: '1.55.0',
    fixture: 'tests/fixtures/qa-os/playwright',
    argv: ['sh', '-c', 'playwright test'],
    network: 'none',
    exitCode: 0,
    status: 'passed',
    durationMs: 1234,
    report: {
      file: 'docs/quality/recipe-recordings/reports/playwright.json',
      sha256: 'c'.repeat(64),
      bytes: 42,
    },
    stdout: { sha256: 'd'.repeat(64), bytes: 10 },
    stderr: { sha256: 'e'.repeat(64), bytes: 0 },
    ...overrides,
  };
}

describe('the recipe recording schema', () => {
  it('parses a passed run with a report', () => {
    const parsed: RecipeRecording = RecipeRecordingSchema.parse(recording());
    expect(parsed.recipeId).toBe('playwright');
    expect(parsed.status).toBe('passed');
    expect(parsed.report?.bytes).toBe(42);
    expect(digest).toMatch(/^sha256:/u);
  });

  it('accepts an exit-code-only run with no report', () => {
    const parsed = RecipeRecordingSchema.parse(recording({ report: null, version: null }));
    expect(parsed.report).toBeNull();
    expect(parsed.version).toBeNull();
  });

  it('refuses a digest that is not a sha256, a negative duration and an unknown status', () => {
    expect(() =>
      RecipeRecordingSchema.parse(recording({ report: { file: 'x', sha256: 'nope', bytes: 1 } })),
    ).toThrow();
    expect(() => RecipeRecordingSchema.parse(recording({ durationMs: -1 }))).toThrow();
    expect(() => RecipeRecordingSchema.parse(recording({ status: 'skipped' }))).toThrow();
  });

  it('refuses a recording with no fixture or no host', () => {
    expect(() => RecipeRecordingSchema.parse(recording({ fixture: '' }))).toThrow();
    expect(() => RecipeRecordingSchema.parse(recording({ host: undefined }))).toThrow();
  });
});
