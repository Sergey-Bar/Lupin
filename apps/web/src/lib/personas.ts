/**
 * The six QA personas, as references to data that already exists.
 *
 * This module adds no formula and reads nothing. It is the table the rest of the persona work
 * is built on: which three questions a person opens Lupin with, which existing number answers
 * each one, which existing attention rule ranks their work, where they land, and where the
 * evidence lives. A persona changes presentation only; it never grants access the API would
 * refuse (plan 1796021458635, decision 2).
 *
 * Every `source` names a module or endpoint that already ships. If a question cannot be
 * answered from that list it does not belong in the table, because the fix would be a new
 * metric rather than a persona view.
 */
import type { PersonaDashboardReading } from '@lupin/shared-contracts';
import type { AttentionItem } from './attention.js';

export type PersonaId =
  'qa-engineer' | 'qa-lead' | 'sdet' | 'release-manager' | 'engineering-manager' | 'developer';

/**
 * The existing sources a persona view may read. Each is a module or a page that already
 * computes or serves the number; the list is deliberately closed.
 */
export const EVIDENCE_SOURCES = [
  'cockpit',
  'quality-pulse',
  'readiness',
  'flake-cost',
  'change-risk',
  'repo-health',
  'test-effectiveness-scorecard',
  'run-analysis',
  'select-tests',
  'runs',
  'portfolio',
  'deliveries',
  'self-checks',
  'dora',
] as const;

export type EvidenceSource = (typeof EVIDENCE_SOURCES)[number];

/**
 * The sources the persona dashboard payload carries, and the reading that answers each.
 *
 * A source absent from this map is not in the payload; its question is answered by the
 * detail page named on the question itself. The table test asserts one of the two is true
 * for every question, so a question cannot be added without an answer.
 */
export const SOURCE_READINGS: Partial<Record<EvidenceSource, PersonaDashboardReading>> = {
  cockpit: 'cockpit',
  readiness: 'readiness',
  'quality-pulse': 'pulse',
  'flake-cost': 'flakeCost',
  'change-risk': 'changeRisk',
  'repo-health': 'repoHealth',
  'test-effectiveness-scorecard': 'testEffectiveness',
};

/**
 * An attention rule the existing ranker already applies, named so a persona can order it.
 * Wave 2.6 wires these ids into `attention.ts`; until then they are the agreed vocabulary.
 */
export const ATTENTION_RULES = [
  'run-failed',
  'run-stuck',
  'repo-grade',
  'delivery-failed',
  'pull-risk',
  'pull-stuck',
  'self-check',
] as const;

export type AttentionRuleId = (typeof ATTENTION_RULES)[number];

export interface PersonaQuestion {
  id: string;
  question: string;
  source: EvidenceSource;
  /** The page that shows the answer, so the question is one click from its evidence. */
  evidence: string;
}

export interface PersonaKpi {
  id: string;
  label: string;
  source: EvidenceSource;
}

export interface PersonaEvidenceLink {
  label: string;
  to: string;
}

export interface Persona {
  id: PersonaId;
  label: string;
  /** One sentence, in the person's own terms, not a feature name. */
  summary: string;
  questions: readonly [PersonaQuestion, PersonaQuestion, PersonaQuestion];
  kpis: readonly PersonaKpi[];
  /** Worst first: the first rule that fires is what this person should see. */
  attention: readonly AttentionRuleId[];
  landing: string;
  evidence: readonly PersonaEvidenceLink[];
}

/** The metric ids a persona may show. Each is computed by a source above, never here. */
export const PERSONA_METRIC_IDS = [
  'pass-rate',
  'failed-tests',
  'flake-rate',
  'readiness',
  'quality-pulse',
  'health-grade',
  'automation-gap',
  'changed-lines-coverage',
  'change-risk',
  'delivery-health',
  'dora',
  'branch-verdict',
] as const;

export type PersonaMetricId = (typeof PERSONA_METRIC_IDS)[number];

export const PERSONAS: readonly Persona[] = [
  {
    id: 'qa-engineer',
    label: 'QA Engineer',
    summary: 'You test the change in front of you and need to know what broke and what to trust.',
    questions: [
      {
        id: 'what-failed',
        question: 'What failed, and is it on my change?',
        source: 'runs',
        evidence: '/dashboard/runs',
      },
      {
        id: 'what-is-flaky',
        question: 'Which tests cannot be trusted?',
        source: 'flake-cost',
        evidence: '/dashboard/flaky/:projectId',
      },
      {
        id: 'what-is-risky',
        question: 'What does this change put at risk?',
        source: 'change-risk',
        evidence: '/dashboard/prs',
      },
    ],
    kpis: [
      { id: 'pass-rate', label: 'Pass rate', source: 'runs' },
      { id: 'failed-tests', label: 'Failing tests', source: 'runs' },
      { id: 'flake-rate', label: 'Flaky share', source: 'flake-cost' },
    ],
    attention: ['run-failed', 'run-stuck', 'pull-risk', 'self-check'],
    landing: '/dashboard/now',
    evidence: [
      { label: 'Runs', to: '/dashboard/runs' },
      { label: 'Flaky tests', to: '/dashboard/flaky/:projectId' },
      { label: 'Quarantine', to: '/dashboard/quarantine' },
      { label: 'Branch verdict', to: '/dashboard/branches/:branch' },
    ],
  },
  {
    id: 'qa-lead',
    label: 'QA Lead',
    summary: 'You decide whether the release can go and which project needs your attention.',
    questions: [
      {
        id: 'can-it-ship',
        question: 'Can this release go?',
        source: 'readiness',
        evidence: '/dashboard/now',
      },
      {
        id: 'is-quality-moving',
        question: 'Is quality getting better or worse?',
        source: 'quality-pulse',
        evidence: '/dashboard/portfolio',
      },
      {
        id: 'which-project',
        question: 'Which repository needs me?',
        source: 'repo-health',
        evidence: '/dashboard',
      },
    ],
    kpis: [
      { id: 'readiness', label: 'Release verdict', source: 'readiness' },
      { id: 'quality-pulse', label: 'Quality trend', source: 'quality-pulse' },
      { id: 'health-grade', label: 'Repository grade', source: 'repo-health' },
    ],
    attention: ['pull-risk', 'repo-grade', 'delivery-failed', 'self-check'],
    landing: '/dashboard/now',
    evidence: [
      { label: 'Now', to: '/dashboard/now' },
      { label: 'Portfolio', to: '/dashboard/portfolio' },
      { label: 'Repositories', to: '/dashboard' },
      { label: 'Delivery', to: '/dashboard/delivery' },
    ],
  },
  {
    id: 'sdet',
    label: 'SDET / Automation Engineer',
    summary: 'You own the suite: its gaps, its hollow tests and whether coverage follows risk.',
    questions: [
      {
        id: 'where-are-gaps',
        question: 'Where is the automation missing?',
        source: 'test-effectiveness-scorecard',
        evidence: '/dashboard/gaps/:projectId',
      },
      {
        id: 'what-is-hollow',
        question: 'Which tests pass without proving anything?',
        source: 'test-effectiveness-scorecard',
        evidence: '/dashboard/hollow/:projectId',
      },
      {
        id: 'is-coverage-following',
        question: 'Is coverage following the risk?',
        source: 'repo-health',
        evidence: '/dashboard/repo/:projectId',
      },
    ],
    kpis: [
      { id: 'automation-gap', label: 'Automation gap', source: 'test-effectiveness-scorecard' },
      { id: 'changed-lines-coverage', label: 'Changed-line coverage', source: 'repo-health' },
      { id: 'flake-rate', label: 'Flaky share', source: 'flake-cost' },
    ],
    attention: ['run-failed', 'run-stuck', 'repo-grade', 'self-check'],
    landing: '/dashboard/insights',
    evidence: [
      { label: 'Tests', to: '/dashboard/insights' },
      { label: 'Automation gaps', to: '/dashboard/gaps/:projectId' },
      { label: 'Hollow tests', to: '/dashboard/hollow/:projectId' },
      { label: 'Flaky tests', to: '/dashboard/flaky/:projectId' },
    ],
  },
  {
    id: 'release-manager',
    label: 'Release Manager',
    summary: 'You need one verdict, the change between releases, and every report accounted for.',
    questions: [
      {
        id: 'is-the-build-ready',
        question: 'Is this build ready to ship?',
        source: 'readiness',
        evidence: '/dashboard/now',
      },
      {
        id: 'what-changed',
        question: 'What changed since the last release?',
        source: 'change-risk',
        evidence: '/dashboard/branches/:branch',
      },
      {
        id: 'did-reports-arrive',
        question: 'Did every scheduled report arrive?',
        source: 'deliveries',
        evidence: '/dashboard/delivery',
      },
    ],
    kpis: [
      { id: 'readiness', label: 'Release verdict', source: 'readiness' },
      { id: 'change-risk', label: 'Change risk', source: 'change-risk' },
      { id: 'delivery-health', label: 'Report delivery', source: 'deliveries' },
    ],
    attention: ['pull-risk', 'delivery-failed', 'self-check', 'run-failed'],
    landing: '/dashboard/now',
    evidence: [
      { label: 'Now', to: '/dashboard/now' },
      { label: 'Branch verdict', to: '/dashboard/branches/:branch' },
      { label: 'Delivery', to: '/dashboard/delivery' },
      { label: 'Report settings', to: '/dashboard/settings/reports' },
    ],
  },
  {
    id: 'engineering-manager',
    label: 'Engineering Manager',
    summary: 'You track whether the team is faster and whether quality is keeping up.',
    questions: [
      {
        id: 'are-we-faster',
        question: 'Are we delivering faster?',
        source: 'dora',
        evidence: '/dashboard/analytics',
      },
      {
        id: 'is-quality-improving',
        question: 'Is quality improving or falling?',
        source: 'quality-pulse',
        evidence: '/dashboard/portfolio',
      },
      {
        id: 'what-blocks-the-team',
        question: 'What is blocking the team?',
        source: 'runs',
        evidence: '/dashboard/prs',
      },
    ],
    kpis: [
      { id: 'dora', label: 'Delivery indicators', source: 'dora' },
      { id: 'quality-pulse', label: 'Quality trend', source: 'quality-pulse' },
      { id: 'health-grade', label: 'Repository grade', source: 'repo-health' },
    ],
    attention: ['pull-stuck', 'repo-grade', 'run-failed', 'self-check'],
    landing: '/dashboard/analytics',
    evidence: [
      { label: 'Trends', to: '/dashboard/analytics' },
      { label: 'Portfolio', to: '/dashboard/portfolio' },
      { label: 'Pull requests', to: '/dashboard/prs' },
      { label: 'Repositories', to: '/dashboard' },
    ],
  },
  {
    id: 'developer',
    label: 'Developer',
    summary: 'You want to know whether your change passes, what to run, and why a test failed.',
    questions: [
      {
        id: 'did-my-change-pass',
        question: 'Did my change pass?',
        source: 'readiness',
        evidence: '/dashboard/branches/:branch',
      },
      {
        id: 'what-should-i-run',
        question: 'Which tests do I need?',
        source: 'select-tests',
        evidence: '/dashboard/runs',
      },
      {
        id: 'why-did-it-fail',
        question: 'Why did this test fail?',
        source: 'run-analysis',
        evidence: '/dashboard/runs/:runId',
      },
    ],
    kpis: [
      { id: 'branch-verdict', label: 'Branch verdict', source: 'readiness' },
      { id: 'changed-lines-coverage', label: 'Changed-line coverage', source: 'repo-health' },
      { id: 'failed-tests', label: 'Failing tests', source: 'runs' },
    ],
    attention: ['run-failed', 'run-stuck', 'pull-stuck', 'self-check'],
    landing: '/dashboard/runs',
    evidence: [
      { label: 'Runs', to: '/dashboard/runs' },
      { label: 'Run detail', to: '/dashboard/runs/:runId' },
      { label: 'Branch verdict', to: '/dashboard/branches/:branch' },
      { label: 'Tests', to: '/dashboard/insights' },
    ],
  },
];

/** The persona a stored or URL value names, or `undefined` for a stale value. */
export function personaById(id: string): Persona | undefined {
  return PERSONAS.find((persona) => persona.id === id);
}

/**
 * The item-id prefixes each attention rule reaches for. The ranker's item ids already carry
 * these prefixes (`run-failed-1`, `health-p1`, …); this is the one place the two vocabularies
 * meet, so a rule renamed in `attention.ts` has one table to update.
 */
const ATTENTION_PREFIXES: Record<AttentionRuleId, readonly string[]> = {
  'run-failed': ['run-failed-'],
  'run-stuck': ['run-stuck-'],
  'repo-grade': ['health-'],
  'delivery-failed': ['delivery-'],
  'pull-risk': ['pull-'],
  'pull-stuck': ['pull-'],
  'self-check': ['self-check-'],
};

/**
 * Reorder what needs a person, for the persona reading.
 *
 * Severity is the first key and is never overridden: something broken outranks something to
 * watch whatever the persona. Within one severity the persona's `attention` order decides,
 * and the original ranking breaks the tie. `null` keeps the order it was given.
 */
export function forPersona(
  persona: PersonaId | null,
  items: readonly AttentionItem[],
): AttentionItem[] {
  const chosen = persona === null ? undefined : personaById(persona);
  if (chosen === undefined) return [...items];
  const prefixes = chosen.attention.flatMap((rule) => ATTENTION_PREFIXES[rule]);
  const rank = (item: AttentionItem) => {
    const index = prefixes.findIndex((prefix) => item.id.startsWith(prefix));
    return index < 0 ? prefixes.length : index;
  };
  const severity = (item: AttentionItem) => (item.severity === 'bad' ? 0 : 1);
  return items
    .map((item, index) => ({ item, index }))
    .sort(
      (left, right) =>
        severity(left.item) - severity(right.item) ||
        rank(left.item) - rank(right.item) ||
        left.index - right.index,
    )
    .map(({ item }) => item);
}

/** The first three evidence links of a persona, as the Home shortcuts. */
export function personaTools(persona: PersonaId): readonly PersonaEvidenceLink[] {
  return (personaById(persona)?.evidence ?? []).slice(0, 3);
}
