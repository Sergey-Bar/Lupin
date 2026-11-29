import type { CampaignChild, CampaignVerdict } from '@lupin/shared-contracts';

/**
 * One campaign's verdict, derived from what is true now.
 *
 * The verdict is **never stored**. A campaign row holds what was planned and which runs it
 * started; the answer is computed from those runs every time it is read, so there is one
 * authority for a suite's status and a campaign cannot disagree with the run it points at.
 *
 * The rules are the plan's CAMPAIGN-1..3, stated in this order:
 *
 * - **CAMPAIGN-1:** any child that failed makes the campaign `failed`, even while the rest
 *   are still running. A failure is already known; waiting does not change it.
 * - `running` while a child is active and none has failed. This is checked before a missing
 *   child: the later suites of a campaign legitimately have no run yet.
 * - **CAMPAIGN-2:** a planned command with no run or no verdict makes the campaign `unknown`.
 *   A suite that never ran is never folded into a pass.
 * - **CAMPAIGN-3:** `passed` only when every planned child passed. An empty plan is refused,
 *   because "everything passed" over nothing is the answer this function exists to prevent.
 */
export interface CampaignAggregate {
  readonly verdict: CampaignVerdict;
  /** Why, in one sentence; `null` for a plain pass. */
  readonly reason: string | null;
}

export interface CampaignPlannedItem {
  readonly suite: string;
  readonly commandId: string;
}

const ACTIVE = new Set(['queued', 'pending', 'claimed', 'running', 'starting']);
const PASSED = new Set(['passed', 'success', 'succeeded']);
const FAILED = new Set(['failed', 'error', 'timed_out', 'interrupted']);

/**
 * The one reading of a run status as a campaign verdict.
 *
 * Exported because the API also renders each child, and a second mapping there is how a
 * queued child came to read `unknown` on the route and `running` in the aggregate. The
 * database's `runs.status` vocabulary is a subset of what this accepts, and the phase-like
 * values are here for a caller that passes a phase by mistake.
 */
export function campaignChildVerdict(status: string | null | undefined): CampaignVerdict | null {
  if (status === null || status === undefined) return null;
  const value = status.toLowerCase();
  if (PASSED.has(value)) return 'passed';
  if (FAILED.has(value)) return 'failed';
  if (ACTIVE.has(value)) return 'running';
  return 'unknown';
}

/** The verdict a child carries, from its explicit verdict or the run status it names. */
function verdictOf(child: CampaignChild | undefined): CampaignVerdict | null {
  if (child === undefined) return null;
  return child.verdict ?? campaignChildVerdict(child.status);
}

/**
 * @throws when `planned` is empty, because an empty plan has no verdict to give
 */
export function aggregateCampaign(
  planned: readonly CampaignPlannedItem[],
  children: readonly CampaignChild[],
): CampaignAggregate {
  if (planned.length === 0) {
    throw new Error('A campaign needs at least one planned suite; an empty plan is refused.');
  }
  const byCommand = new Map<string, CampaignChild>();
  for (const child of children) byCommand.set(child.commandId, child);

  const failed = planned.filter((item) => verdictOf(byCommand.get(item.commandId)) === 'failed');
  if (failed.length > 0) {
    const suites = [...new Set(failed.map((item) => item.suite))];
    return {
      verdict: 'failed',
      reason: `${suites.length === 1 ? 'The suite' : 'The suites'} ${suites.join(', ')} failed.`,
    };
  }

  const running = planned.filter((item) => verdictOf(byCommand.get(item.commandId)) === 'running');
  if (running.length > 0) {
    return {
      verdict: 'running',
      reason: `${String(running.length)} of ${String(planned.length)} suites are still running.`,
    };
  }

  const missing = planned.filter((item) => {
    const verdict = verdictOf(byCommand.get(item.commandId));
    return verdict === null || verdict === 'unknown';
  });
  if (missing.length > 0) {
    const suites = [...new Set(missing.map((item) => item.suite))];
    return {
      verdict: 'unknown',
      reason: `${suites.join(', ')} ${suites.length === 1 ? 'has' : 'have'} no run or no verdict, so this campaign cannot pass.`,
    };
  }

  return { verdict: 'passed', reason: null };
}
