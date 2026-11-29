import { and, count, eq } from 'drizzle-orm';
import { onboardingProgress, projects, runners, runs } from '@lupin/db';
import {
  ONBOARDING_STEPS,
  type Onboarding,
  type OnboardingStep,
  type OnboardingStepId,
} from '@lupin/shared-contracts';
import { DomainError, ErrorCode } from '../errors/domain-error.js';
import type { ProjectRegistryServiceOptions } from './project-registry-service.js';

/**
 * The "Get set up" checklist, derived from what exists rather than from what someone ticked.
 *
 * A step is `done` when the workspace actually has the thing — a project, a channel, a
 * teammate, a run — so the checklist cannot claim a setup that is not there, and a step a
 * person skipped turns `done` by itself once they do it later. Only *skips* and the dismissal
 * of the whole card are stored, in `onboarding_progress`, per workspace.
 */
export interface OnboardingOptions {
  db: ProjectRegistryServiceOptions['db'];
  workspaceId: string;
}

const CHECKLIST = 'checklist';

const STEP_META: Record<OnboardingStepId, Pick<OnboardingStep, 'title' | 'who' | 'href'>> = {
  repository: {
    title: 'Connect a repository',
    who: 'operator',
    href: '/dashboard/settings/projects',
  },
  runner: { title: 'Check the runner', who: 'operator', href: '/dashboard/runner' },
  // Opening the project is reading; starting its first run is an operator's, and the step
  // body says which half a viewer is being asked to hand over.
  project: { title: 'Open a project', who: 'operator', href: '/dashboard/now' },
  done: { title: 'Done', who: 'viewer', href: '/dashboard/now' },
};

async function has(
  options: OnboardingOptions,
  table: typeof projects | typeof runners | typeof runs,
): Promise<boolean> {
  const [row] = await options.db
    .select({ n: count() })
    .from(table)
    .where(eq(table.workspaceId, options.workspaceId));
  return Number(row?.n ?? 0) > 0;
}

export async function readOnboarding(options: OnboardingOptions): Promise<Onboarding> {
  const [project, runner, run, stored] = await Promise.all([
    has(options, projects),
    has(options, runners),
    has(options, runs),
    options.db
      .select()
      .from(onboardingProgress)
      .where(eq(onboardingProgress.workspaceId, options.workspaceId)),
  ]);
  const skipped = new Set(stored.map((row) => row.step));
  // "Done" is the last step and is reached when the three before it are.
  const done = project && runner && run;
  const facts: Record<OnboardingStepId, boolean> = {
    repository: project,
    runner,
    project: run,
    done,
  };
  const steps: OnboardingStep[] = ONBOARDING_STEPS.map((id) => ({
    id,
    ...STEP_META[id],
    state: facts[id] ? 'done' : skipped.has(id) ? 'skipped' : 'todo',
  }));
  return {
    steps,
    done: steps.filter((step) => step.state === 'done').length,
    total: steps.length,
    dismissed: skipped.has(CHECKLIST),
  };
}

/** Records that a step was skipped, or (`checklist`) that the whole card was dismissed. */
export async function dismissOnboardingStep(
  options: OnboardingOptions,
  step: string,
  actor: string,
): Promise<void> {
  if (step !== CHECKLIST && !(ONBOARDING_STEPS as readonly string[]).includes(step)) {
    throw new DomainError(ErrorCode.NOT_FOUND, `There is no setup step called ${step}.`);
  }
  const now = new Date();
  await options.db
    .insert(onboardingProgress)
    .values({
      workspaceId: options.workspaceId,
      step,
      state: 'skipped',
      updatedBy: actor,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [onboardingProgress.workspaceId, onboardingProgress.step],
      set: { state: 'skipped', updatedBy: actor, updatedAt: now },
    });
}

/** Undoes every skip and the dismissal, so the wizard can be run again from Settings. */
export async function resetOnboarding(options: OnboardingOptions): Promise<void> {
  await options.db
    .delete(onboardingProgress)
    .where(and(eq(onboardingProgress.workspaceId, options.workspaceId)));
}
