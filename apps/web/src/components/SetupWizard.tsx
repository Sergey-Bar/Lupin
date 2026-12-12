import React from 'react';
import { Button, ButtonLink, CircleCheck, Wordmark } from '@lupin/ui';
import type { Onboarding, OnboardingStepId } from '@lupin/shared-contracts';
import { useResource } from '../hooks/useResource.js';
import type { HealthClient, WhoAmI } from '../lib/health-client.js';
import type { NotificationsClient } from '../lib/notifications-client.js';
import type { QaClient } from '../lib/qa-client.js';
import { canAdminister, canOperate } from '../lib/roles.js';
import { explain, type SettingsClient } from '../lib/settings-client.js';
import { AccessGate } from './Access.js';
import { UserText } from './Bidi.js';
import { ConnectRepository } from './ConnectRepository.js';
import { Panel } from './kit.js';
import { useToast } from './Toasts.js';
import { SETUP_LATER_KEY, putOffSetup as putOff } from '../lib/first-run.js';

export { SETUP_LATER_KEY };

/** Set once the welcome has been passed, so a returning reader goes straight to their step. */
export const SETUP_WELCOMED_KEY = 'lupin-setup-welcomed';

function welcomed(): boolean {
  try {
    return localStorage.getItem(SETUP_WELCOMED_KEY) === '1';
  } catch {
    return false;
  }
}

function rememberWelcomed(): void {
  try {
    localStorage.setItem(SETUP_WELCOMED_KEY, '1');
  } catch {
    // Private mode: the welcome shows again next visit, which is harmless.
  }
}

/** The short name under each bar of the stepper: what the step is, in one word or two. */
const STEP_LABEL: Record<OnboardingStepId, string> = {
  repository: 'Repository',
  runner: 'Runner',
  project: 'First run',
  done: 'Done',
};

/** The welcome's three steps: the work, not the closing "Done". */
const WELCOME_STEPS = [
  {
    title: 'Connect a repository',
    line: 'Lupin finds your test commands. Your code is not changed.',
  },
  { title: 'Check the runner', line: 'The runner runs those commands on this machine.' },
  { title: 'See your first result', line: 'Start one run and Home shows whether you can ship.' },
] as const;

/**
 * The first thing a fresh install sees: what is ahead, how long it takes, and one way in. Only
 * when nothing is done or skipped yet, and once per browser.
 */
function Welcome({ onStart }: { onStart: () => void }): React.ReactElement {
  return (
    <section
      data-testid="setup-welcome"
      aria-labelledby="setup-welcome-title"
      className="grid gap-6 rounded-2xl surface-pane p-6 sm:p-8 animate-reveal"
    >
      <h2 id="setup-welcome-title" className="text-xl font-semibold text-fg">
        Three steps to your first result
      </h2>
      <ol className="grid gap-4">
        {WELCOME_STEPS.map((step, index) => (
          <li key={step.title} className="flex items-start gap-4">
            <span
              aria-hidden
              className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/12 text-sm font-semibold tabular-nums text-primary"
            >
              {index + 1}
            </span>
            <span className="grid gap-0.5">
              <span className="text-base font-medium text-fg">{step.title}</span>
              <span className="text-sm text-fg-muted">{step.line}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="text-sm text-fg-muted">
        About two minutes. Skip any step and come back to it later.
      </p>
      <div>
        <Button type="button" className="min-h-11 px-6" onClick={onStart}>
          Get started
        </Button>
      </div>
    </section>
  );
}

/**
 * First-run setup: four steps from an empty install to a first run, without a terminal.
 *
 * - **Progress is the server's**, derived from what exists (`GET /api/v1/onboarding`), so a
 *   reload, a second tab or a step done elsewhere is reflected, and the wizard resumes at the
 *   first step not yet done.
 * - **Every step can be skipped and come back to.** Skipping is recorded, and the cockpit's
 *   checklist offers the skipped steps later.
 * - **Focus follows the step**: each step's heading takes focus when it opens, so a keyboard
 *   or screen-reader user hears where they are.
 */
export interface SetupClients {
  health: HealthClient;
  settings: SettingsClient;
  qa: QaClient;
  notifications: NotificationsClient;
}

const STEP_COPY: Record<OnboardingStepId, { title: string; why: string }> = {
  repository: {
    title: 'Connect a repository',
    why: 'Lupin scans it for test commands, coverage and reports. Nothing is changed in your code.',
  },
  runner: {
    title: 'Check the runner',
    why: 'The runner executes your test commands on this machine. Open it and check it is healthy.',
  },
  project: {
    title: 'Open a project',
    why: 'One project is all it takes to see a result. This step completes when the first run lands.',
  },
  done: {
    title: 'Done',
    why: 'The repository, the runner and a first result are in place. Everything else is optional and lives in Settings.',
  },
};

/**
 * The order a first-time reader meets the steps. The server's list is the progress; this is
 * only the order it is walked in. Four steps, because a local install should show a result
 * before it asks for anything that leaves the machine.
 */
const STEP_ORDER: readonly OnboardingStepId[] = ['repository', 'runner', 'project', 'done'];

function inOrder(steps: Onboarding['steps']): Onboarding['steps'] {
  const rank = (id: OnboardingStepId) => STEP_ORDER.indexOf(id);
  return [...steps].sort((a, b) => rank(a.id) - rank(b.id));
}

/**
 * One segment per step, together the progress bar. Each segment is a button that jumps to its
 * step; its title is read out, the bar is what is seen.
 */
function Stepper({
  steps,
  current,
  onSelect,
}: {
  steps: Onboarding['steps'];
  current: number;
  onSelect: (index: number) => void;
}): React.ReactElement {
  return (
    <ol aria-label="Setup steps" className="grid grid-cols-4 gap-1.5">
      {steps.map((step, index) => {
        const done = step.state === 'done';
        const here = index === current;
        return (
          <li key={step.id}>
            <button
              type="button"
              data-step={step.id}
              aria-current={here ? 'step' : undefined}
              title={STEP_COPY[step.id].title}
              onClick={() => onSelect(index)}
              className="group block w-full rounded-sm py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
            >
              <span
                aria-hidden
                className={`block h-1.5 rounded-full transition-colors duration-100 motion-reduce:transition-none ${
                  here
                    ? 'bg-primary'
                    : done
                      ? 'bg-success'
                      : 'bg-surface-muted group-hover:bg-border-strong'
                }`}
              />
              <span
                aria-hidden
                className={`mt-2 block truncate text-start text-xs ${
                  here ? 'font-medium text-fg' : 'text-fg-muted'
                }`}
              >
                {STEP_LABEL[step.id]}
              </span>
              <span className="sr-only">
                {STEP_COPY[step.id].title}
                {done ? ', done' : step.state === 'skipped' ? ', skipped' : ', to do'}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The last step hands over to the runner rather than starting a run itself: the runner is
 * where a run is confirmed with its exact command on screen, and a second way to start one
 * would be a second place that decision is made. The step completes when the first run lands.
 */
function ProjectStep({ qa, who }: { qa: QaClient; who: WhoAmI }): React.ReactElement {
  const projects = useResource(() => qa.listProjects(), [qa]);
  if (projects.status === 'loading') {
    return (
      <p role="status" className="text-sm text-fg-muted">
        Reading projects...
      </p>
    );
  }
  if (projects.status === 'error') {
    return (
      <p role="alert" className="text-sm text-danger">
        {projects.message}
      </p>
    );
  }
  const project = projects.value[0];
  if (project === undefined) {
    return <p className="text-sm text-fg-muted">Connect a repository first: go back one step.</p>;
  }
  if (!canOperate(who)) {
    return (
      <p className="text-sm text-fg-muted">Ask an operator or admin to start the first run.</p>
    );
  }
  return (
    <div className="grid gap-3">
      <p className="text-sm text-fg">
        The runner lists the commands Lupin found in{' '}
        <UserText className="font-medium">{project.name}</UserText>. Pick one, check the exact
        command it will run, and start it.
      </p>
      <div>
        <ButtonLink href="/dashboard/runner">Open the runner</ButtonLink>
      </div>
      <p className="text-sm text-fg-muted">
        No command to run here? Upload results from CI with the lupin CLI instead; this step
        completes either way.
      </p>
    </div>
  );
}

function StepBody({
  step,
  clients,
  who,
  onProgress,
}: {
  step: OnboardingStepId;
  clients: SetupClients;
  who: WhoAmI;
  onProgress: () => void;
}): React.ReactElement {
  switch (step) {
    case 'repository':
      return canOperate(who) ? (
        <ConnectRepository client={clients.settings} onConnected={onProgress} />
      ) : (
        <p className="text-sm text-fg-muted">Ask an operator or admin to connect a repository.</p>
      );
    case 'runner':
      return (
        <div className="grid gap-3">
          <div>
            <ButtonLink href="/dashboard/runner">Open the runner</ButtonLink>
          </div>
          <p className="text-sm text-fg-muted">
            Started without a runner? Stop Lupin and run{' '}
            <code className="tabular-nums text-xs">./start.sh --with-runner --repo PATH</code>, then
            reload this page.
          </p>
        </div>
      );
    case 'project':
      return <ProjectStep qa={clients.qa} who={who} />;
    case 'done':
      return (
        <p className="text-sm text-fg">
          Setup is complete. Home shows the release verdict and what needs you; optional services
          live in Settings.
        </p>
      );
  }
}
function Finished({
  steps,
  done,
  total,
  heading,
}: {
  steps: Onboarding['steps'];
  done: number;
  total: number;
  heading: React.RefObject<HTMLHeadingElement | null>;
}): React.ReactElement {
  const left = steps.filter((step) => step.state !== 'done');
  return (
    <Panel title="Setup">
      <div className="grid gap-4" data-testid="setup-finished">
        {left.length === 0 ? (
          <CircleCheck
            data-testid="setup-check"
            aria-hidden
            className="size-12 text-success animate-zoom-in-95"
          />
        ) : null}
        <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold text-fg outline-none">
          {left.length === 0 ? "You're set up" : "You're ready to go"}
        </h2>
        <p className="text-sm text-fg-muted">
          {done} of {total} steps done.{' '}
          {left.length === 0
            ? 'Everything is connected.'
            : 'The dashboard keeps a checklist of what is left, so you can finish later.'}
        </p>
        {left.length === 0 ? null : (
          <ul className="grid gap-1 text-sm">
            {left.map((step) => (
              <li key={step.id}>
                <a
                  className="text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
                  href={step.href}
                >
                  {STEP_COPY[step.id].title}
                </a>
              </li>
            ))}
          </ul>
        )}
        <div>
          <ButtonLink href="/dashboard/now">Go to Home</ButtonLink>
        </div>
      </div>
    </Panel>
  );
}

/** A setup nobody has started opens on the welcome, once. */
function needsWelcome(steps: ReadonlyArray<{ state: string }>, greeted: boolean): boolean {
  return !greeted && steps.every((step) => step.state === 'todo');
}

function Wizard({ clients, who }: { clients: SetupClients; who: WhoAmI }): React.ReactElement {
  const toast = useToast();
  const [version, setVersion] = React.useState(0);
  const onboarding = useResource(
    () => clients.settings.getOnboarding(),
    [clients.settings, version],
  );
  const [current, setCurrent] = React.useState<number | null>(null);
  const [greeted, setGreeted] = React.useState(welcomed);
  const heading = React.useRef<HTMLHeadingElement>(null);
  const moved = React.useRef(false);

  // Resume at the first step not done, once, when progress first arrives.
  React.useEffect(() => {
    if (onboarding.status !== 'ready' || current !== null) return;
    const next = inOrder(onboarding.value.steps).findIndex((step) => step.state === 'todo');
    setCurrent(next === -1 ? onboarding.value.steps.length : next);
  }, [onboarding, current]);

  React.useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [current]);

  if (onboarding.status === 'error') {
    return (
      <p role="alert" className="text-sm text-danger">
        Setup could not be read: {onboarding.message}
      </p>
    );
  }
  if (onboarding.status === 'loading' || current === null) {
    return (
      <p role="status" className="text-sm text-fg-muted">
        Reading your setup...
      </p>
    );
  }
  const { done, total } = onboarding.value;
  const steps = inOrder(onboarding.value.steps);
  if (needsWelcome(steps, greeted)) {
    return (
      <Welcome
        onStart={() => {
          rememberWelcomed();
          moved.current = true;
          setGreeted(true);
        }}
      />
    );
  }
  const go = (index: number) => {
    moved.current = true;
    setCurrent(Math.max(0, Math.min(index, steps.length)));
  };
  const refresh = () => setVersion((count) => count + 1);

  if (current >= steps.length) {
    return <Finished steps={steps} done={done} total={total} heading={heading} />;
  }

  const step = steps[current];
  if (step === undefined) return <></>;
  const copy = STEP_COPY[step.id];
  const skip = () => {
    if (!canAdminister(who)) {
      go(current + 1);
      return;
    }
    clients.settings
      .dismissStep(step.id)
      .then(() => {
        refresh();
        go(current + 1);
      })
      .catch((error: unknown) =>
        toast({
          tone: 'danger',
          title: 'Could not skip',
          description: explain(error, 'The request failed.'),
        }),
      );
  };

  return (
    <div className="grid gap-5">
      <div className="grid gap-1">
        {/* The stepper shows where you are; the words say only how much is done. */}
        <div className="flex items-baseline justify-between gap-3 text-xs text-fg-muted">
          <span className="font-medium text-fg">
            Step {Math.min(current + 1, steps.length)} of {steps.length}
          </span>
          <span data-testid="setup-progress">{done} done</span>
        </div>
        <div
          role="progressbar"
          aria-label="Setup progress"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          className="sr-only"
        />
        <Stepper steps={steps} current={current} onSelect={go} />
      </div>
      <section
        aria-labelledby="setup-step-title"
        className="grid content-start gap-4 rounded-2xl surface-pane p-5 sm:p-6 animate-fade-in"
        key={step.id}
      >
        <div className="grid gap-1">
          <h2
            id="setup-step-title"
            ref={heading}
            tabIndex={-1}
            className="text-xl font-semibold text-fg outline-none"
          >
            {copy.title}
          </h2>
          <p className="max-w-measure text-sm text-pretty text-fg-muted">{copy.why}</p>
          {step.state === 'done' ? (
            <p className="flex items-center gap-1.5 text-sm text-success" role="status">
              <CircleCheck aria-hidden className="size-4" /> Done
            </p>
          ) : step.state === 'skipped' ? (
            <p className="text-sm text-fg-muted">Skipped</p>
          ) : null}
        </div>
        <StepBody step={step.id} clients={clients} who={who} onProgress={refresh} />
        <div
          data-testid="setup-actions"
          className="sticky bottom-0 -mx-5 -mb-5 flex flex-wrap items-center gap-3 rounded-b-lg border-t border-border bg-surface px-5 py-4 sm:-mx-6 sm:-mb-6 sm:px-6"
        >
          {current > 0 ? (
            <Button
              type="button"
              variant="ghost"
              className="min-h-10"
              onClick={() => go(current - 1)}
            >
              Back
            </Button>
          ) : null}
          <span className="flex-1" />
          {step.state === 'done' || step.id === 'done' ? (
            <Button type="button" className="min-h-10" onClick={() => go(current + 1)}>
              Continue
            </Button>
          ) : (
            <Button type="button" variant="ghost" className="min-h-10" onClick={skip}>
              Skip for now
            </Button>
          )}
        </div>
      </section>
    </div>
  );
}

export function SetupPage({ clients }: { clients: SetupClients }): React.ReactElement {
  // Full-screen, outside the app frame: the root draws no sidebar or bars on this path. The page
  // takes the full height of the dashboard layout's wrapper (a block box, so `h-full` rather
  // than `flex-1`) and is itself the region that scrolls, so a long step or the finished view
  // never makes main or the document scroll, and the step's sticky actions stay on screen.
  return (
    <div
      data-testid="setup-page"
      className="mx-auto flex h-full min-h-0 w-full max-w-2xl flex-col gap-6 overflow-y-auto py-2 sm:py-8 [&>*]:shrink-0"
    >
      <header className="flex items-center justify-between gap-3">
        <Wordmark decorative />
        <a
          href="/dashboard/now"
          onClick={putOff}
          className="inline-flex min-h-10 items-center rounded-md px-2 text-sm text-fg-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
        >
          Do this later
        </a>
      </header>
      <div className="grid gap-1">
        <h1 className="text-3xl font-semibold tracking-tight text-fg">Set up Lupin</h1>
        <p className="text-base text-fg-muted">
          Lupin reads your tests and tells you whether a release is safe to ship.
        </p>
      </div>
      <AccessGate health={clients.health}>
        {(who) => <Wizard clients={clients} who={who} />}
      </AccessGate>
    </div>
  );
}
