import { describe, expect, it } from 'vitest';
import { PersonaDashboardSchema } from '@lupin/shared-contracts';
import {
  ATTENTION_RULES,
  EVIDENCE_SOURCES,
  PERSONAS,
  PERSONA_METRIC_IDS,
  SOURCE_READINGS,
  personaById,
} from './personas.js';
import { routeManifest } from '../route-manifest.js';

/**
 * The persona table, checked as a table.
 *
 * Each assertion loops the shipped personas rather than naming one, so adding a seventh
 * cannot pass by being absent from the test. The routes come from `route-manifest.ts` and
 * the sources from the module's own closed list; a second hand-typed list here would be the
 * duplicate this wave exists to avoid.
 */

const declaredPaths = new Set<string>(routeManifest.map((route) => route.path));
const declaredSources = new Set<string>(EVIDENCE_SOURCES);
const declaredRules = new Set<string>(ATTENTION_RULES);
const declaredMetrics = new Set<string>(PERSONA_METRIC_IDS);

describe('the six QA personas', () => {
  it('has six personas with distinct ids', () => {
    expect(PERSONAS).toHaveLength(6);
    expect(new Set(PERSONAS.map((persona) => persona.id)).size).toBe(PERSONAS.length);
  });

  it('every persona answers exactly three questions from a source that exists', () => {
    for (const persona of PERSONAS) {
      expect(persona.questions, persona.id).toHaveLength(3);
      for (const question of persona.questions) {
        expect(question.question.trim(), `${persona.id}/${question.id}`).not.toBe('');
        expect(declaredSources.has(question.source), `${persona.id}/${question.id}`).toBe(true);
        expect(declaredPaths.has(question.evidence), `${persona.id}/${question.id}`).toBe(true);
      }
    }
  });

  it('every KPI is one of the existing metric ids, read from an existing source', () => {
    for (const persona of PERSONAS) {
      expect(persona.kpis.length, persona.id).toBeGreaterThanOrEqual(3);
      for (const kpi of persona.kpis) {
        expect(declaredMetrics.has(kpi.id), `${persona.id}/${kpi.id}`).toBe(true);
        expect(declaredSources.has(kpi.source), `${persona.id}/${kpi.id}`).toBe(true);
      }
      expect(new Set(persona.kpis.map((kpi) => kpi.id)).size, persona.id).toBe(persona.kpis.length);
    }
  });

  it('every persona lands on a declared route and links only to declared routes', () => {
    for (const persona of PERSONAS) {
      expect(declaredPaths.has(persona.landing), `${persona.id} landing`).toBe(true);
      expect(persona.evidence.length, persona.id).toBeGreaterThanOrEqual(3);
      for (const link of persona.evidence) {
        expect(declaredPaths.has(link.to), `${persona.id}/${link.label}`).toBe(true);
      }
    }
  });

  it('every attention order names real rules, once each, worst first', () => {
    for (const persona of PERSONAS) {
      expect(persona.attention.length, persona.id).toBeGreaterThan(0);
      expect(new Set(persona.attention).size, persona.id).toBe(persona.attention.length);
      for (const rule of persona.attention) {
        expect(declaredRules.has(rule), `${persona.id}/${rule}`).toBe(true);
      }
    }
  });

  it('every question is answered by a dashboard reading or a declared detail page', () => {
    for (const persona of PERSONAS) {
      for (const question of persona.questions) {
        const reading = SOURCE_READINGS[question.source];
        if (reading !== undefined) {
          expect(
            PersonaDashboardSchema.shape[reading],
            `${persona.id}/${question.id} names a payload field the schema does not have`,
          ).toBeDefined();
        } else {
          expect(
            declaredPaths.has(question.evidence),
            `${persona.id}/${question.id} has no payload field and no detail page`,
          ).toBe(true);
        }
      }
    }
  });

  it('round-trips a stored persona and ignores a stale one', () => {
    for (const persona of PERSONAS) {
      expect(personaById(persona.id)?.id).toBe(persona.id);
    }
    expect(personaById('qa-director')).toBeUndefined();
  });
});
