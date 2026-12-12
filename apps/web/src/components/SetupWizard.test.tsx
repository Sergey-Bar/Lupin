import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Onboarding, OnboardingStep } from '@lupin/shared-contracts';
import type { NotificationsClient } from '../lib/notifications-client.js';
import type { QaClient } from '../lib/qa-client.js';
import { expectNoBlockingAxeViolations } from '../test-axe.js';
import { health, settingsClient } from '../test-utils.js';
import { SetupChecklist } from './SetupChecklist.js';
import {
  SETUP_LATER_KEY,
  SETUP_WELCOMED_KEY,
  SetupPage,
  type SetupClients,
} from './SetupWizard.js';
import { ToastProvider } from './Toasts.js';

const META: Record<OnboardingStep['id'], Pick<OnboardingStep, 'title' | 'who' | 'href'>> = {
  repository: {
    title: 'Connect a repository',
    who: 'operator',
    href: '/dashboard/settings/projects',
  },
  runner: { title: 'Check the runner', who: 'operator', href: '/dashboard/runner' },
  project: { title: 'Open a project', who: 'operator', href: '/dashboard/now' },
  done: { title: 'Done', who: 'viewer', href: '/dashboard/now' },
};

function onboarding(
  states: Partial<Record<OnboardingStep['id'], OnboardingStep['state']>> = {},
  dismissed = false,
): Onboarding {
  const steps = (Object.keys(META) as Array<OnboardingStep['id']>).map((id) => ({
    id,
    ...META[id],
    state: states[id] ?? 'todo',
  }));
  return { steps, done: steps.filter((step) => step.state === 'done').length, total: 4, dismissed };
}

const SHOP = {
  id: 'p1',
  workspaceId: 'ws-1',
  name: 'Shop',
  slug: 'shop',
  repoPath: '/s',
  detectorVersion: 1,
  createdAt: '2026-11-01T00:00:00.000Z',
};

function clients(
  overrides: Parameters<typeof settingsClient>[0] = {},
  role: 'viewer' | 'admin' = 'admin',
): SetupClients {
  let state = onboarding();
  return {
    health: health({ role }),
    settings: settingsClient({
      getOnboarding: vi.fn(async () => state),
      dismissStep: vi.fn(async (step: string) => {
        state = onboarding({
          ...Object.fromEntries(state.steps.map((s) => [s.id, s.state])),
          [step]: 'skipped',
        });
        return state;
      }),
      registerProject: vi.fn(async () => {
        state = onboarding({ repository: 'done' });
        return {
          project: { id: 'p1', name: 'Shop' },
          commands: [{ id: 'node.test', label: 'npm test' }],
        };
      }),
      ...overrides,
    }),
    qa: { listProjects: vi.fn(async () => [SHOP]) } as unknown as QaClient,
    notifications: { createChannel: vi.fn(async () => ({})) } as unknown as NotificationsClient,
  };
}

function wizard(setup: SetupClients) {
  return render(
    <ToastProvider>
      <SetupPage clients={setup} />
    </ToastProvider>,
  );
}

describe('the welcome', () => {
  beforeEach(() => localStorage.removeItem(SETUP_WELCOMED_KEY));

  it('greets a fresh install with the three steps ahead, how long they take, and one way in', async () => {
    const user = userEvent.setup();
    const { container } = wizard(clients());
    const welcome = await screen.findByTestId('setup-welcome');
    expect(
      within(welcome).getByRole('heading', { level: 2, name: 'Three steps to your first result' }),
    ).toBeInTheDocument();
    expect(
      within(welcome)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      expect.stringContaining('Connect a repository'),
      expect.stringContaining('Check the runner'),
      expect.stringContaining('See your first result'),
    ]);
    expect(within(welcome).getByText(/About two minutes/u)).toBeInTheDocument();
    await expectNoBlockingAxeViolations(container);
    await user.click(within(welcome).getByRole('button', { name: 'Get started' }));
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Connect a repository' }),
    ).toBeInTheDocument();
    expect(localStorage.getItem(SETUP_WELCOMED_KEY)).toBe('1');
  });

  it('does not greet twice, or greet an install that has already begun', async () => {
    localStorage.setItem(SETUP_WELCOMED_KEY, '1');
    const first = wizard(clients());
    await screen.findByRole('heading', { level: 2, name: 'Connect a repository' });
    expect(screen.queryByTestId('setup-welcome')).toBeNull();
    first.unmount();
    localStorage.removeItem(SETUP_WELCOMED_KEY);
    const begun = onboarding({ repository: 'done' });
    wizard(clients({ getOnboarding: vi.fn(async () => begun) }));
    await screen.findByRole('heading', { level: 2, name: 'Check the runner' });
    expect(screen.queryByTestId('setup-welcome')).toBeNull();
  });
});

describe('the steps, said plainly', () => {
  beforeEach(() => localStorage.setItem(SETUP_WELCOMED_KEY, '1'));

  it('names every step under its bar and says which one of four this is', async () => {
    wizard(clients());
    await screen.findByRole('heading', { level: 2, name: 'Connect a repository' });
    const stepper = screen.getByRole('list', { name: 'Setup steps' });
    for (const label of ['Repository', 'Runner', 'First run', 'Done']) {
      expect(within(stepper).getByText(label)).toBeVisible();
    }
    expect(screen.getByText('Step 1 of 4')).toBeInTheDocument();
  });

  it('ends on a check mark when everything is in place', async () => {
    const done = onboarding(Object.fromEntries(Object.keys(META).map((id) => [id, 'done'])));
    wizard(clients({ getOnboarding: vi.fn(async () => done) }));
    expect(await screen.findByTestId('setup-check')).toBeInTheDocument();
  });
});

describe('the setup wizard', () => {
  beforeEach(() => localStorage.setItem(SETUP_WELCOMED_KEY, '1'));

  it('resumes at the repository step and walks four steps toward a result', async () => {
    const { container } = wizard(clients());
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Connect a repository' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('setup-progress')).toHaveTextContent(/^0 done$/u);
    const order = within(screen.getByRole('list', { name: 'Setup steps' }))
      .getAllByRole('button')
      .map((button) => button.getAttribute('data-step'));
    // No AI, notifications or teammates: a local install shows a result before it asks for
    // anything that leaves the machine.
    expect(order).toEqual(['repository', 'runner', 'project', 'done']);
    await expectNoBlockingAxeViolations(container);
  });

  it('opens outside the app frame with a way out that is remembered', async () => {
    localStorage.removeItem(SETUP_LATER_KEY);
    const user = userEvent.setup();
    wizard(clients());
    await screen.findByRole('heading', { level: 2, name: 'Connect a repository' });
    const later = screen.getByRole('link', { name: 'Do this later' });
    expect(later).toHaveAttribute('href', '/dashboard/now');
    await user.click(later);
    expect(localStorage.getItem(SETUP_LATER_KEY)).toBe('1');
  });

  it('skips a step, records it, and goes back on request', async () => {
    const user = userEvent.setup();
    const setup = clients();
    wizard(setup);
    await user.click(await screen.findByRole('button', { name: 'Skip for now' }));
    await waitFor(() => expect(setup.settings.dismissStep).toHaveBeenCalledWith('repository'));
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Check the runner' }),
    ).toBeInTheDocument();
    expect(
      await within(screen.getByRole('list', { name: 'Setup steps' })).findByRole('button', {
        name: 'Connect a repository, skipped',
      }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Connect a repository' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Skipped')).toBeInTheDocument();
  });

  it('says why a skip could not be recorded and stays on the step', async () => {
    const user = userEvent.setup();
    wizard(
      clients({
        dismissStep: vi.fn(async () => {
          throw Object.assign(new Error('x'), { detail: 'Onboarding is read-only' });
        }),
      }),
    );
    await user.click(await screen.findByRole('button', { name: 'Skip for now' }));
    expect(await screen.findByText('Could not skip')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Connect a repository' }),
    ).toBeInTheDocument();
  });

  it('hands the runner and the first project to their pages, and ends with what is left', async () => {
    const user = userEvent.setup();
    wizard(clients());
    await screen.findByRole('heading', { level: 2, name: 'Connect a repository' });
    await user.click(
      within(screen.getByRole('list', { name: 'Setup steps' })).getByRole('button', {
        name: /Check the runner/u,
      }),
    );
    expect(await screen.findByRole('link', { name: 'Open the runner' })).toHaveAttribute(
      'href',
      '/dashboard/runner',
    );
    await user.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Open a project' }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Open the runner' })).toHaveAttribute(
      'href',
      '/dashboard/runner',
    );
    await user.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Done' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const finished = await screen.findByTestId('setup-finished');
    expect(within(finished).getByRole('link', { name: 'Check the runner' })).toHaveAttribute(
      'href',
      '/dashboard/runner',
    );
  });

  it('says "You\'re set up" when every step is done', async () => {
    const done = onboarding(Object.fromEntries(Object.keys(META).map((id) => [id, 'done'])));
    wizard(clients({ getOnboarding: vi.fn(async () => done) }));
    expect(await screen.findByRole('heading', { name: "You're set up" })).toBeInTheDocument();
  });

  it('tells a viewer who can do each step instead of offering forms', async () => {
    wizard(clients({}, 'viewer'));
    expect(
      await screen.findByText('Ask an operator or admin to connect a repository.'),
    ).toBeInTheDocument();
  });

  it('says so when setup cannot be read', async () => {
    wizard(
      clients({
        getOnboarding: vi.fn(async () =>
          Promise.reject(Object.assign(new Error('x'), { detail: 'API down' })),
        ),
      }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Setup could not be read: API down');
  });
});

describe('the cockpit checklist', () => {
  const source = (state: Onboarding, role: 'viewer' | 'admin' | null = 'admin') => ({
    load: vi.fn(async () => state),
    dismiss: vi.fn(async () => state),
    role: vi.fn(async () => role),
  });

  it('shows progress, the next step and the rest, and an admin can dismiss it', async () => {
    const user = userEvent.setup();
    const checklist = source(onboarding({ repository: 'done', runner: 'skipped' }));
    const { container } = render(<SetupChecklist source={checklist} />);
    expect(await screen.findByTestId('setup-checklist-progress')).toHaveTextContent(
      'Setup 1 of 4 · Next: check the runner',
    );
    expect(screen.getByRole('progressbar', { name: 'Setup progress' })).toHaveAttribute(
      'aria-valuenow',
      '1',
    );
    expect(within(screen.getByTestId('checklist-runner')).getByRole('link')).toHaveTextContent(
      'Check the runner (skipped)',
    );
    await expectNoBlockingAxeViolations(container);
    await user.click(screen.getByRole('button', { name: 'Dismiss the setup checklist' }));
    expect(checklist.dismiss).toHaveBeenCalled();
    expect(screen.queryByTestId('setup-checklist')).toBeNull();
  });

  it('takes one line on the home page, and folds the steps until asked', async () => {
    render(<SetupChecklist source={source(onboarding({ repository: 'done' }))} />);
    expect(await screen.findByTestId('setup-checklist-progress')).toHaveTextContent('Setup 1 of 4');
    const steps = screen.getByTestId('setup-checklist-steps');
    expect(steps.tagName).toBe('DETAILS');
    expect(steps).not.toHaveAttribute('open');
  });

  it('lets focus mode put it away: setup is not the work', async () => {
    render(<SetupChecklist source={source(onboarding({ repository: 'done' }))} />);
    expect(await screen.findByTestId('setup-checklist')).toHaveAttribute(
      'data-chrome',
      'secondary',
    );
  });

  it('is read-only for a viewer, naming who can finish each step', async () => {
    render(<SetupChecklist source={source(onboarding(), 'viewer')} />);
    expect(await screen.findByTestId('checklist-runner')).toHaveTextContent(
      'Check the runner — ask an operator',
    );
    expect(screen.queryByRole('link', { name: 'Continue setup' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Dismiss the setup checklist' })).toBeNull();
  });

  it('hides itself when every step is done or the card was dismissed', async () => {
    const all = onboarding(Object.fromEntries(Object.keys(META).map((id) => [id, 'done'])));
    const { container, rerender } = render(<SetupChecklist source={source(all)} />);
    await waitFor(() => expect(container).toBeEmptyDOMElement());
    rerender(<SetupChecklist source={source(onboarding({}, true))} />);
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });
});

describe('the project step', () => {
  async function openProject(setup: SetupClients) {
    const user = userEvent.setup();
    wizard(setup);
    await screen.findByRole('heading', { level: 2, name: /Connect a repository/u });
    await user.click(
      within(screen.getByRole('list', { name: 'Setup steps' })).getByRole('button', {
        name: /Open a project/u,
      }),
    );
    return user;
  }

  it('asks for a repository first when none is connected', async () => {
    const setup = clients();
    setup.qa = { listProjects: vi.fn(async () => []) } as unknown as QaClient;
    await openProject(setup);
    expect(
      await screen.findByText('Connect a repository first: go back one step.'),
    ).toBeInTheDocument();
  });

  it('says why the projects could not be read', async () => {
    const setup = clients();
    setup.qa = {
      listProjects: vi.fn(async () =>
        Promise.reject(Object.assign(new Error('x'), { detail: 'Registry down' })),
      ),
    } as unknown as QaClient;
    await openProject(setup);
    expect(await screen.findByText('Registry down')).toBeInTheDocument();
  });

  it('tells a viewer who can start the run', async () => {
    const setup = clients({}, 'viewer');
    await openProject(setup);
    expect(
      await screen.findByText('Ask an operator or admin to start the first run.'),
    ).toBeInTheDocument();
  });
});
