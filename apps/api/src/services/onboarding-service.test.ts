import { afterEach, describe, expect, it } from 'vitest';
import * as schema from '@lupin/db';
import { migratedDatabase, type MigratedDb } from '../test-support/migrated-database.js';
import {
  dismissOnboardingStep,
  readOnboarding,
  type OnboardingOptions,
} from './onboarding-service.js';

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

async function setup() {
  const { db, close } = await migratedDatabase();
  closers.push(close);
  const options: OnboardingOptions = { db: db as never, workspaceId: 'ws-1' };
  return { db, options, other: { ...options, workspaceId: 'ws-2' } };
}

async function addProject(db: MigratedDb, workspaceId: string): Promise<string> {
  const [row] = await db
    .insert(schema.projects)
    .values({ workspaceId, name: 'Shop', slug: 'shop', repoPath: '/repo' } as never)
    .returning({ id: schema.projects.id });
  return (row as { id: string }).id;
}

async function addRunner(db: MigratedDb, workspaceId: string): Promise<void> {
  await db.insert(schema.runners).values({
    workspaceId,
    name: `local-${workspaceId}`,
    version: '7.0.0',
    os: 'linux',
    arch: 'x64',
    tokenHash: `hash-${workspaceId}`,
    tokenExpiresAt: new Date(Date.now() + 86_400_000),
  } as never);
}

const stateOf = (onboarding: Awaited<ReturnType<typeof readOnboarding>>, id: string) =>
  onboarding.steps.find((step) => step.id === id)?.state;

describe('onboarding', () => {
  it('is four steps with nothing to do on a fresh install', async () => {
    const { options } = await setup();
    const fresh = await readOnboarding(options);
    expect(fresh).toMatchObject({ done: 0, total: 4, dismissed: false });
    expect(fresh.steps.map((step) => step.id)).toEqual(['repository', 'runner', 'project', 'done']);
  });

  it('derives the four steps from a project, a runner and a run', async () => {
    const { db, options } = await setup();
    const projectId = await addProject(db, 'ws-1');
    expect(stateOf(await readOnboarding(options), 'repository')).toBe('done');
    expect(stateOf(await readOnboarding(options), 'runner')).toBe('todo');
    await addRunner(db, 'ws-1');
    expect(stateOf(await readOnboarding(options), 'runner')).toBe('done');
    await db
      .insert(schema.runs)
      .values({ workspaceId: 'ws-1', projectId, startedAt: new Date(), status: 'passed' } as never);
    const onboarding = await readOnboarding(options);
    expect(onboarding.done).toBe(4);
    expect(onboarding.steps.every((step) => step.state === 'done')).toBe(true);
  });

  it('names who can finish each step and where', async () => {
    const { options } = await setup();
    const { steps } = await readOnboarding(options);
    expect(steps.find((step) => step.id === 'repository')).toMatchObject({
      who: 'operator',
      href: expect.stringContaining('/settings/projects'),
    });
    expect(steps.find((step) => step.id === 'runner')).toMatchObject({
      who: 'operator',
      href: expect.stringContaining('/runner'),
    });
    expect(steps.find((step) => step.id === 'done')).toMatchObject({ who: 'viewer' });
  });

  it('remembers a skipped step and the dismissed checklist, per workspace', async () => {
    const { options, other } = await setup();
    await dismissOnboardingStep(options, 'runner', 'alice');
    expect(stateOf(await readOnboarding(options), 'runner')).toBe('skipped');
    await dismissOnboardingStep(options, 'checklist', 'alice');
    expect((await readOnboarding(options)).dismissed).toBe(true);
    await dismissOnboardingStep(options, 'runner', 'alice');
    expect(stateOf(await readOnboarding(other), 'runner')).toBe('todo');
    expect((await readOnboarding(other)).dismissed).toBe(false);
  });

  it('does not count another workspace’s project, runner or run', async () => {
    const { db, options, other } = await setup();
    const projectId = await addProject(db, 'ws-2');
    await addRunner(db, 'ws-2');
    await db
      .insert(schema.runs)
      .values({ workspaceId: 'ws-2', projectId, startedAt: new Date(), status: 'passed' } as never);
    expect((await readOnboarding(options)).done).toBe(0);
    expect((await readOnboarding(other)).done).toBe(4);
  });

  it('lets a done step stay done even after it was skipped', async () => {
    const { db, options } = await setup();
    await dismissOnboardingStep(options, 'repository', 'alice');
    await addProject(db, 'ws-1');
    expect(stateOf(await readOnboarding(options), 'repository')).toBe('done');
  });

  it('refuses an unknown step', async () => {
    const { options } = await setup();
    await expect(dismissOnboardingStep(options, 'nope', 'alice')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
