import type {
  DeliverySummary,
  GithubPullItem,
  Portfolio,
  SelfCheckItemContract,
} from '@lupin/shared-contracts';
import type { Run } from './api.js';
import { RISK_WORD, pullRequestRiskPath, riskyPull } from './change-risk.js';

/**
 * "What needs me now", as at most five items, worst first, each with one action.
 *
 * Pure, so the ranking is tested as a function rather than through a page. The inputs are
 * what the dashboard already reads — runs, the portfolio, report deliveries — so the Now
 * page adds no endpoint and no second opinion about what a failure is.
 */
export interface AttentionItem {
  id: string;
  severity: 'bad' | 'caution';
  title: string;
  detail: string;
  /** The one thing to do about it. */
  action: { label: string; to: string };
  /**
   * What Lupin can do about it for you, in one click, when the page can take the action.
   * `failed` is the count of tests the retry names; zero means the run listed none, so the
   * retry repeats the whole run.
   */
  auto?: { kind: 'retry-run'; runId: string; failed: number };
  /** When it happened, for ordering and the "new since your last visit" marker. */
  at: string;
}

export const MAX_ATTENTION = 5;
/** How long a run may stay in `running` before it is worth asking about. */
export const STUCK_MS = 60 * 60_000;
const NEEDS_ATTENTION = new Set(['C', 'D', 'F']);

function runLabel(run: Run): string {
  return run.suite ?? run.testType ?? `run ${run.id.slice(0, 8)}`;
}

/**
 * What broke, said as the work: how many tests, on which branch. `browser failed` named a test
 * type, which tells nobody where to look.
 */
export function failureTitle(run: Run): string {
  const failed = run.summary?.failed ?? 0;
  const where = run.branch ?? runLabel(run);
  if (failed <= 0) return `${where} is failing`;
  return `${String(failed)} ${failed === 1 ? 'test' : 'tests'} failing on ${where}`;
}

/**
 * How many tests a "retry what failed" would run: the same statuses the API's
 * `scope: 'failed'` picks up, so the button's count is the run's size.
 */
export function failedTests(run: Run): number {
  return (run.tests ?? []).filter((test) => test.status === 'failed' || test.status === 'timed_out')
    .length;
}

/** The retry button says what it will run: the broken tests by count, or the whole run. */
export function retryLabel(failed: number): string {
  if (failed === 0) return 'Retry now';
  return failed === 1 ? 'Retry the failed test' : `Retry ${String(failed)} failed tests`;
}

function runItems(runs: readonly Run[], now: Date): AttentionItem[] {
  // One classifier for "a run that needs you", shared with the sidebar's count. This used to
  // re-implement `runsNeedingYou`'s newest-finished-per-branch rule, which is how a page and a
  // count drift apart; now the page renders exactly the two lists that function returns.
  const { red, stuck } = runsNeedingYou(runs, now);
  return [...red, ...stuck].flatMap((run) => {
    const item = runItem(run, now);
    return item === null ? [] : [item];
  });
}

/** The one item a run asks for: a failure to fix, a run that looks stuck, or nothing. */
function runItem(run: Run, now: Date): AttentionItem | null {
  if (run.outcome === 'failed' || run.outcome === 'blocked') {
    return {
      id: `run-failed-${run.id}`,
      severity: 'bad',
      title: failureTitle(run),
      detail: run.suite ?? (run.branch === null ? 'Latest run' : 'Latest run on this branch'),
      action: { label: 'Open run', to: `/dashboard/runs/${run.id}` },
      auto: { kind: 'retry-run', runId: run.id, failed: failedTests(run) },
      at: run.completedAt ?? run.startedAt ?? run.createdAt,
    };
  }
  if (!isStuck(run, now)) return null;
  return {
    id: `run-stuck-${run.id}`,
    severity: 'caution',
    title: `${runLabel(run)} has been running over an hour`,
    detail: 'It may be stuck',
    action: { label: 'Open run', to: `/dashboard/runs/${run.id}` },
    at: run.startedAt ?? run.createdAt,
  };
}

function isStuck(run: Run, now: Date): boolean {
  return (
    run.phase === 'running' &&
    run.startedAt !== null &&
    now.getTime() - new Date(run.startedAt).getTime() > STUCK_MS
  );
}

function portfolioItems(portfolio: Portfolio | null): AttentionItem[] {
  if (portfolio === null) return [];
  return portfolio.projects
    .filter(
      (entry) =>
        (entry.letter !== null && NEEDS_ATTENTION.has(entry.letter)) || (entry.trend ?? 0) < 0,
    )
    .map((entry) => ({
      id: `health-${entry.projectId}`,
      severity:
        entry.letter === 'F' || entry.letter === 'D' ? ('bad' as const) : ('caution' as const),
      title: `${entry.name} is graded ${entry.letter ?? '—'}`,
      detail: entry.limiter ?? 'Health is falling',
      action: { label: 'Open health', to: `/dashboard/repo/${entry.projectId}` },
      at: entry.lastReportAt ?? '1970-01-01T00:00:00.000Z',
    }));
}

function deliveryItems(deliveries: readonly DeliverySummary[]): AttentionItem[] {
  const failed = deliveries.filter((delivery) => delivery.status === 'failed');
  const [latest] = failed;
  if (latest === undefined) return [];
  return [
    {
      id: `delivery-${latest.id}`,
      severity: 'caution',
      title:
        failed.length === 1
          ? 'A report did not arrive'
          : `${String(failed.length)} reports did not arrive`,
      detail: latest.errorCode ?? 'Delivery failed',
      action: { label: 'Open reports', to: '/dashboard/settings/reports' },
      at: latest.scheduledFor,
    },
  ];
}

export interface AttentionInput {
  runs: readonly Run[];
  portfolio: Portfolio | null;
  deliveries: readonly DeliverySummary[];
  /** Open pull requests, when GitHub is connected. */
  pulls?: readonly GithubPullItem[];
  /**
   * What the install noticed about itself (plan 1795712849115 task 16): a runner offline, results
   * gone quiet, a connector failing. Already one fix each, so they rank beside everything else.
   */
  selfChecks?: readonly SelfCheckItemContract[];
  now: Date;
}

/** Every item, worst first and newest first within a severity, and how many there were. */
export function rankAttention(input: AttentionInput): { items: AttentionItem[]; total: number } {
  const all = [
    ...runItems(input.runs, input.now),
    ...portfolioItems(input.portfolio),
    ...deliveryItems(input.deliveries),
    ...pullItems(input.pulls ?? []),
    ...(input.selfChecks ?? []).map((check) => ({
      id: check.id,
      severity: check.severity,
      title: check.title,
      detail: check.detail,
      action: check.fix,
      at: check.at,
    })),
  ].sort((a, b) =>
    a.severity === b.severity ? b.at.localeCompare(a.at) : a.severity === 'bad' ? -1 : 1,
  );
  return { items: all.slice(0, MAX_ATTENTION), total: all.length };
}

/**
 * Reorder what needs a person for a persona, after severity.
 *
 * Severity is never overridden: something broken outranks something to watch whatever the
 * persona. Within one severity the prefix order decides, and the original ranking breaks the
 * tie. The persona module owns which prefixes belong to a persona; this owns the sort, so the
 * page and any other reader of the same list cannot order it differently.
 *
 * @param prefixes item-id prefixes in the persona's priority order
 * @param items the ranked attention list
 */
export function personaAttention(
  prefixes: readonly string[],
  items: readonly AttentionItem[],
): AttentionItem[] {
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

/** Whether something happened since the person last opened the Now page. */
export function isNew(item: AttentionItem, lastVisit: string | null): boolean {
  return lastVisit !== null && item.at > lastVisit;
}

/** The risk item: a high or critical change at its current head, linking to why. */
function riskItem(pull: GithubPullItem): AttentionItem | null {
  const risk = pull.risk;
  if (!riskyPull(pull) || risk === null || risk === undefined) return null;
  return {
    id: `pull-${pull.id}`,
    severity: risk.level === 'critical' ? 'bad' : 'caution',
    title: `PR #${String(pull.number)}: ${RISK_WORD[risk.level].toLowerCase()} (${String(risk.score)} points)`,
    detail: `${pull.repository} · ${pull.title}`,
    action: { label: 'See why', to: pullRequestRiskPath(pull.projectId, pull.number) },
    at: risk.assessedAt,
  };
}

/** The stuck item: blocked by failing checks, or sent back for changes. */
function stuckItem(pull: GithubPullItem): AttentionItem | null {
  const blocked = pull.checksState === 'failure';
  const changes = pull.reviewDecision === 'changes_requested';
  if (!blocked && !changes) return null;
  return {
    id: `pull-${pull.id}`,
    severity: blocked ? 'bad' : 'caution',
    title: blocked
      ? `PR #${String(pull.number)} is blocked by failing checks`
      : `PR #${String(pull.number)} needs changes`,
    detail: `${pull.repository} · ${pull.title}`,
    action: {
      label: 'Open PR',
      to: `/dashboard/prs?project=${encodeURIComponent(pull.projectId)}`,
    },
    at: pull.lastActivityAt,
  };
}

/**
 * Open pull requests worth a person, said as the work. A change assessed high or critical at its
 * current head comes first, linking to its risk; otherwise one blocked by failing checks (a red
 * item) or sent back for changes (a caution). One item per pull request. Drafts are the author's
 * own business and are skipped.
 */
export function pullItems(pulls: readonly GithubPullItem[]): AttentionItem[] {
  return pulls.flatMap((pull) => {
    if (pull.state !== 'open' || pull.draft) return [];
    return riskItem(pull) ?? stuckItem(pull) ?? [];
  });
}

/**
 * The runs the Runs area asks a reader about: each branch whose newest *finished* run is red,
 * then any run that has been going for over an hour. One function, so the Runs page and the
 * sidebar's count can never disagree about what needs you.
 */
export function runsNeedingYou(runs: readonly Run[], now: Date): { red: Run[]; stuck: Run[] } {
  // Newest by when the run started, else when it was recorded: reports uploaded together after
  // the fact carry their own start, and the upload order is not the order they ran in.
  const began = (run: Run) => Date.parse(run.startedAt ?? run.createdAt);
  const ordered = [...runs].sort((a, b) => began(b) - began(a));
  const red = [...newestFinishedPerBranch(ordered)].filter(
    (run) => run.outcome === 'failed' || run.outcome === 'blocked',
  );
  // Running runs have no outcome, so they are looked at apart from the per-branch verdict.
  const stuck = ordered.filter((run) => isStuckRun(run, now));
  return { red, stuck };
}

/**
 * A branch is judged by its newest *finished* run: a queued or cancelled retry says nothing
 * about whether the code is green, and must not hide the red run behind it.
 */
function newestFinishedPerBranch(ordered: readonly Run[]): Iterable<Run> {
  const newest = new Map<string, Run>();
  for (const run of ordered) {
    if (run.outcome === null || run.outcome === 'cancelled') continue;
    const key = run.branch ?? run.suite ?? run.id;
    if (!newest.has(key)) newest.set(key, run);
  }
  return newest.values();
}

function isStuckRun(run: Run, now: Date): boolean {
  return (
    run.phase === 'running' &&
    run.startedAt !== null &&
    now.getTime() - new Date(run.startedAt).getTime() > STUCK_MS
  );
}
