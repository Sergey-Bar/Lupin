import { describe, expect, it } from 'vitest';
import { recipeHint } from './agent-registry.js';

describe('the recipe hint on a 501', () => {
  it('names the recipe a configured category would need', () => {
    expect(recipeHint('load', 'run')).toMatch(/`k6-load`/);
    expect(recipeHint('security', 'scan')).toMatch(/`zap-baseline`/);
    expect(recipeHint('browser', 'run')).toMatch(/`playwright`/);
    expect(recipeHint('api', 'run')).toMatch(/`bruno`/);
  });

  it('names the recipes this install actually carries', () => {
    const hint = recipeHint('load', 'run') ?? '';
    expect(hint).toMatch(/this install has /);
    expect(hint).toContain('k6-load');
    expect(hint).toContain('zap-baseline');
  });

  it('says nothing extra for a domain with no planned recipe', () => {
    expect(recipeHint('mobile', 'run')).toBeNull();
  });
});
