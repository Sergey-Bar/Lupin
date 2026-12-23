/**
 * Failure diagnosis over a recorded corpus, with the score the targets are measured on.
 *
 * This is the seeded first step of the diagnosis capability: a deterministic classifier over
 * the failure text (the same text the failure-cluster signature normalises), every answer
 * naming the phrase it matched so the diagnosis is a statement about the message rather than
 * an opaque label. The corpus in `docs/quality/diagnosis-corpus.json` is labelled by hand; the
 * test in `diagnosis.test.ts` runs this classifier over it and fails when micro precision or
 * recall falls below the corpus's stated targets.
 */
export const DIAGNOSIS_CAUSES = [
  'database',
  'selector',
  'timeout',
  'auth',
  'dependency',
  'unknown',
] as const;
export type DiagnosisCause = (typeof DIAGNOSIS_CAUSES)[number];

export interface DiagnosisInput {
  message: string;
}

export interface Diagnosis {
  cause: DiagnosisCause;
  /** The literal substring that decided the cause; empty for `unknown`. */
  cited: string;
}

interface CausePattern {
  cause: Exclude<DiagnosisCause, 'unknown'>;
  patterns: readonly RegExp[];
}

const CAUSE_PATTERNS: readonly CausePattern[] = [
  {
    cause: 'auth',
    patterns: [
      /\b(?:401|403)\b/u,
      /\bunauthori[sz]ed\b/iu,
      /\bforbidden\b/iu,
      /\btoken (?:is )?(?:expired|invalid)\b/iu,
      /\bbad credentials\b/iu,
    ],
  },
  {
    cause: 'dependency',
    patterns: [
      /\bENOTFOUND\b/u,
      /\bCannot find (?:module|package)\b/iu,
      /\bmodule not found\b/iu,
      /\bECONNREFUSED\b/u,
    ],
  },
  {
    cause: 'database',
    patterns: [
      /\brelation "[^"]+" does not exist\b/iu,
      /\bdeadlock detected\b/iu,
      /\bcurrent transaction is aborted\b/iu,
      /\bduplicate key value\b/iu,
      /\bpostgres(?:ql)?\b/iu,
    ],
  },
  {
    cause: 'selector',
    patterns: [
      /\blocator\b/iu,
      /\bgetBy(?:Role|Text|Label|TestId)\b/u,
      /\bwaiting for (?:selector|locator)\b/iu,
      /\belement is not (?:visible|attached)\b/iu,
      /\bno element matches\b/iu,
    ],
  },
  {
    cause: 'timeout',
    patterns: [
      /\b(?:timed? out|timeout|TimeoutError)\b/iu,
      /\bexceeded .* (?:ms|seconds?)\b/iu,
      /\bdeadline exceeded\b/iu,
    ],
  },
];

export function diagnoseFailure(input: DiagnosisInput): Diagnosis {
  for (const entry of CAUSE_PATTERNS) {
    for (const pattern of entry.patterns) {
      const match = pattern.exec(input.message);
      if (match !== null) return { cause: entry.cause, cited: match[0] };
    }
  }
  return { cause: 'unknown', cited: '' };
}

export interface DiagnosisCorpusCase {
  id: string;
  message: string;
  cause: DiagnosisCause;
}

export interface DiagnosisCorpus {
  version: number;
  targets: { precision: number; recall: number };
  cases: DiagnosisCorpusCase[];
}

export interface DiagnosisMetrics {
  precision: number;
  recall: number;
  correct: number;
  total: number;
  wrong: Array<{ id: string; expected: DiagnosisCause; got: DiagnosisCause; cited: string }>;
}

interface DiagnosisCounts {
  tp: number;
  fp: number;
  fn: number;
  correct: number;
}

function countCase(
  counts: DiagnosisCounts,
  item: DiagnosisCorpusCase,
  prediction: Diagnosis,
): DiagnosisMetrics['wrong'][number] | null {
  if (prediction.cause === item.cause) {
    counts.correct += 1;
    if (item.cause !== 'unknown') counts.tp += 1;
    return null;
  }
  if (prediction.cause !== 'unknown') counts.fp += 1;
  if (item.cause !== 'unknown') counts.fn += 1;
  return {
    id: item.id,
    expected: item.cause,
    got: prediction.cause,
    cited: prediction.cited,
  };
}

function ratioOf(tp: number, denominator: number, totalCases: number): number {
  if (denominator !== 0) return tp / denominator;
  return totalCases === 0 ? 1 : 0;
}

/**
 * Micro precision and recall over one prediction per case.
 *
 * With one predicted cause per case, true positives, false positives and false negatives are
 * counted per (case, cause) pair: a wrong cause adds a false positive for the predicted label
 * and a false negative for the true one. A case predicted `unknown` that is truly not `unknown`
 * is a false negative; a true `unknown` predicted as a known cause is a false positive.
 */
export function scoreDiagnosis(
  cases: readonly DiagnosisCorpusCase[],
  predict: (caseItem: DiagnosisCorpusCase) => Diagnosis,
): DiagnosisMetrics {
  const counts: DiagnosisCounts = { tp: 0, fp: 0, fn: 0, correct: 0 };
  const wrong: DiagnosisMetrics['wrong'] = [];
  for (const item of cases) {
    const problem = countCase(counts, item, predict(item));
    if (problem !== null) wrong.push(problem);
  }
  return {
    precision: ratioOf(counts.tp, counts.tp + counts.fp, cases.length),
    recall: ratioOf(counts.tp, counts.tp + counts.fn, cases.length),
    correct: counts.correct,
    total: cases.length,
    wrong,
  };
}

export function evaluateDiagnosisCorpus(corpus: DiagnosisCorpus): DiagnosisMetrics {
  return scoreDiagnosis(corpus.cases, (item) => diagnoseFailure({ message: item.message }));
}
