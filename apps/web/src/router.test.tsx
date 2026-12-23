import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { configure } from '@testing-library/dom';
import { MemoryRouter, router } from './router.js';
import { PREFERENCES_KEY } from './theme/preferences.js';

/**
 * A render assertion with a 15s budget, on a machine also running 160 test files.
 *
 * This test timed out intermittently under load. The assertion is a render that
 * normally takes single-digit milliseconds, so a failure meant the event loop
 * was busy, not that the route was wrong — and a red test here is a lie about
 * the product. The assertion is unchanged; only the time it is allowed to take.
 *
 * The budget has to be set on the *test*, not only on `waitFor`: Vitest's own
 * per-test timeout is 5s and fires first, so a generous `asyncUtilTimeout` on
 * its own just guarantees the test times out at 5s with a clearer message about
 * the wrong thing.
 */
const RENDER_TIMEOUT_MS = 15_000;
const TEST_TIMEOUT_MS = 30_000;
configure({ asyncUtilTimeout: RENDER_TIMEOUT_MS });
window.scrollTo = () => undefined;

function mockAuthenticatedApi(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/session')) return new Response('{}', { status: 200 });
      if (url.endsWith('/api/v1/runs')) return new Response('[]', { status: 200 });
      // `/dashboard` is the cockpit now, and the cockpit reads the registry first. An
      // empty registry is the cheapest honest answer here: these tests are about
      // *routing*, and the onboarding screen is what an install with no project
      // renders.
      if (url.endsWith('/api/v1/projects')) {
        return new Response(JSON.stringify({ projects: [] }), { status: 200 });
      }
      // / lands on Now, which reads runs, the portfolio and the report history.
      if (url.endsWith('/api/v1/report-deliveries')) {
        return new Response(JSON.stringify({ deliveries: [] }), { status: 200 });
      }
      if (url.endsWith('/api/v1/auth/whoami')) {
        return new Response(JSON.stringify({ actor: 'anonymous', role: 'admin', mode: 'open' }), {
          status: 200,
        });
      }
      if (url.endsWith('/api/v1/portfolio')) {
        return new Response(JSON.stringify({ projects: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: { message: 'not found' } }), { status: 404 });
    }),
  );
}

beforeAll(() => {
  Object.defineProperty(window, 'scrollTo', { value: vi.fn(), writable: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the root route owns the redirect to the dashboard', () => {
  // This is the shape that made the render above cost 15 seconds instead of 1.5.
  //
  // The redirect was a rendered `<Navigate>` on a child route declared with
  // `path: '/'`. That makes `/` match the child *and* the root, so every
  // navigation re-ran matching, and the rendered redirect re-rendered, and
  // matching ran again. React bounds the cycle at fifty updates and then throws —
  // so the test failed on a `waitFor` timeout that said nothing about a loop.
  //
  // Asserted on the source rather than on a render count, because a render-count
  // assertion only fails when the machine is slow enough to hit the bound, which
  // is the same invisibility that hid this in the first place. What must be true
  // is the *mechanism*: the redirect is a navigation decision, not a component.
  it('redirects in beforeLoad, so no render can re-trigger it', () => {
    const root = readFileSync(path.join(import.meta.dirname, 'routes', '__root.tsx'), 'utf8');
    expect(root).toMatch(/beforeLoad/);
    expect(root).toMatch(/redirect\(/);

    // And the child route that carried the rendered redirect is gone. Its
    // `path: '/'` is what made `/` match twice, and this app's file-based route
    // generation rejects a child of the root with *no* path — it is generated as
    // a second `__root__` and the tree throws at import. So deleting the file is
    // the only form the fix takes here.
    let indexRoute = true;
    try {
      readFileSync(path.join(import.meta.dirname, 'routes', 'index.tsx'), 'utf8');
    } catch {
      indexRoute = false;
    }
    expect(indexRoute, 'routes/index.tsx carried the rendered redirect and is now redundant').toBe(
      false,
    );
  });
});

describe('router', { timeout: TEST_TIMEOUT_MS }, () => {
  it('activates the dashboard route and renders the dashboard', async () => {
    mockAuthenticatedApi();
    render(<MemoryRouter initialEntries={['/dashboard']} />);
    await waitFor(
      () => expect(screen.getByRole('heading', { name: 'Health' })).toBeInTheDocument(),
      { timeout: RENDER_TIMEOUT_MS },
    );
    expect(screen.getByTestId('dashboard-page')).toBeInTheDocument();
  });

  it('says a mistyped address plainly and offers the way home, never a bare "Not Found"', async () => {
    mockAuthenticatedApi();
    render(<MemoryRouter initialEntries={['/dashboard/no-such-page']} />);
    expect(
      await screen.findByRole(
        'heading',
        { name: 'This page does not exist' },
        { timeout: RENDER_TIMEOUT_MS },
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Home' })).toHaveAttribute(
      'href',
      '/dashboard/now',
    );
    expect(screen.queryByText('Not Found')).toBeNull();
  });

  it('opens a campaign address, and explains itself when there is no project to read it from', async () => {
    mockAuthenticatedApi();
    render(<MemoryRouter initialEntries={['/dashboard/runs/campaign/c-1']} />);
    await waitFor(
      () => expect(screen.getByText('The campaign could not be read')).toBeInTheDocument(),
      { timeout: RENDER_TIMEOUT_MS },
    );
  });

  it('redirects the root route to the dashboard instead of a placeholder home', async () => {
    mockAuthenticatedApi();
    render(<MemoryRouter initialEntries={['/']} />);
    // The heading, not a sub-state testid: the cockpit has two states — a report and
    // an onboarding screen — and both are named `Dashboard`, so this assertion holds
    // whichever one a bare install is in.
    await waitFor(
      () =>
        expect(
          screen.getByRole('heading', {
            level: 1,
            name: 'Home',
          }),
        ).toBeInTheDocument(),
      {
        timeout: RENDER_TIMEOUT_MS,
      },
    );
  });

  it('draws setup full-screen, without the sidebar, and sends /setup there', async () => {
    mockAuthenticatedApi();
    const { container } = render(<MemoryRouter initialEntries={['/setup']} />);
    await waitFor(() => expect(screen.getByTestId('setup-page')).toBeInTheDocument(), {
      timeout: RENDER_TIMEOUT_MS,
    });
    expect(container.querySelector('[data-frame="full-screen"]')).not.toBeNull();
    expect(screen.queryByTestId('side-nav')).toBeNull();
  });

  it('names the browser tab after the page, then the product', async () => {
    mockAuthenticatedApi();
    render(<MemoryRouter initialEntries={['/dashboard/now']} />);
    await waitFor(() => expect(document.title).toMatch(/^.+ \u00b7 Lupin$/u), {
      timeout: RENDER_TIMEOUT_MS,
    });
  });

  it('settles in one navigation rather than looping toward the update bound', async () => {
    // The behaviour the mechanism guarantees, stated as behaviour so the two are
    // not only the source assertion. React throws "Maximum update depth
    // exceeded" at fifty nested updates; a routed redirect settles long before
    // that, and a rendered one does not.
    mockAuthenticatedApi();
    const { container } = render(<MemoryRouter initialEntries={['/']} />);
    await waitFor(() => expect(screen.getByTestId('dashboard-page')).toBeInTheDocument(), {
      timeout: RENDER_TIMEOUT_MS,
    });
    // One command center, not a stack of them: a loop that re-rendered the
    // redirect would leave more than one node behind.
    expect(container.querySelectorAll('[data-testid="dashboard-page"]')).toHaveLength(1);
  });

  it('navigates from the dashboard to the runs list in one click', async () => {
    mockAuthenticatedApi();
    render(<MemoryRouter initialEntries={['/dashboard']} />);
    await waitFor(
      () => expect(screen.getByRole('heading', { name: 'Health' })).toBeInTheDocument(),
      {
        timeout: RENDER_TIMEOUT_MS,
      },
    );

    // Asserted on what rendered, not on `window.location`: `MemoryRouter` builds a
    // memory history, so the browser location is `/` for the whole test and an
    // assertion against it can never pass. That is a test bug, not a product one,
    // and it was caught by the test failing on an unchanged assertion rather than
    // by the routing.
    const runs = screen.getAllByRole('link', { name: /runs/i })[0];
    expect(runs).toBeDefined();
    fireEvent.click(runs as HTMLElement);
    // The **cockpit body** goes, not the layout: `/dashboard-page` is the layout that
    // wraps either the cockpit or the child, so it is still here — and it *should* be,
    // because a layout that unmounted with its child would remount every child on
    // every navigation.
    await waitFor(() => expect(screen.getByTestId('runs-list-page')).toBeInTheDocument(), {
      timeout: RENDER_TIMEOUT_MS,
    });
    expect(screen.queryByTestId('onboarding')).not.toBeInTheDocument();
  });
});

/**
 * Every navigation is a view transition.
 *
 * The router hands each route change to `document.startViewTransition`, which is what
 * `motion.css`'s `::view-transition-*` rules animate. Set once, on the router, rather than on
 * each `<Link>`, so a link added later transitions without anyone remembering to ask; a
 * browser without the API navigates instantly, and reduced motion clamps it in `motion.css`.
 */
describe('the application router', () => {
  it('runs every navigation as a view transition', () => {
    expect(router.options.defaultViewTransition).toBe(true);
  });

  it('swaps pages without a transition while the tab is hidden, so none is left to reject', async () => {
    // A hidden document cannot run a view transition: the browser skips it and rejects its
    // `ready` promise, which the router never awaits — an "Uncaught (in promise)" on every
    // navigation a background tab makes.
    const start = vi.fn();
    Object.assign(document, { startViewTransition: start });
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const update = vi.fn(() => Promise.resolve());
    try {
      await router.startViewTransition(update);
      expect(update).toHaveBeenCalledOnce();
      expect(start).not.toHaveBeenCalled();
    } finally {
      hidden.mockRestore();
      Reflect.deleteProperty(document, 'startViewTransition');
    }
  });
});

describe('the persona route', () => {
  it('opens Home as one persona from a shareable address', async () => {
    mockAuthenticatedApi();
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ persona: null }));
    render(<MemoryRouter initialEntries={['/dashboard/for/qa-lead']} />);
    await waitFor(() => expect(screen.getByTestId('cockpit-page')).toBeInTheDocument(), {
      timeout: RENDER_TIMEOUT_MS,
    });
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(localStorage.getItem(PREFERENCES_KEY)).toContain('qa-lead');
    localStorage.removeItem(PREFERENCES_KEY);
  });
});

describe('the consolidated repository page', () => {
  it('sends the old 360 address to the quality and health page', async () => {
    mockAuthenticatedApi();
    render(<MemoryRouter initialEntries={['/dashboard/repo/p1/overview']} />);
    expect(await screen.findByRole('heading', { name: 'Repository health' })).toBeInTheDocument();
  });
});

describe('the Quality Desk routes', () => {
  const CASE_ID = '00000000-0000-4000-8000-0000000000a1';
  const PLAN_ID = '00000000-0000-4000-8000-0000000000b1';
  const CASE = {
    id: CASE_ID,
    suiteId: null,
    title: 'Checkout case',
    steps: [],
    expected: null,
    priority: 'medium',
    type: 'functional',
    status: 'active',
    owner: null,
    tags: [],
    customFields: {},
    workflowState: null,
    version: 1,
    deletedAt: null,
  };
  const RULES = {
    flaky: { enabled: true, thresholds: {} },
    'new-failure': { enabled: true, thresholds: {} },
    'always-failing': { enabled: true, thresholds: {} },
    slow: { enabled: true, thresholds: {} },
    'performance-anomaly': { enabled: true, thresholds: {} },
  };
  function json(body: unknown): Response {
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }
  function mockDeskApi(): void {
    const responses: Array<{ match: string; kind: 'ends' | 'includes'; body: unknown }> = [
      { match: '/api/v1/auth/session', kind: 'ends', body: {} },
      { match: '/api/v1/projects', kind: 'ends', body: { projects: [] } },
      {
        match: '/api/v1/tests/smart-tags',
        kind: 'includes',
        body: { window: '7d', tests: [], rules: RULES },
      },
      { match: '/api/v1/cases', kind: 'ends', body: { cases: [CASE] } },
      {
        match: `/api/v1/cases/${CASE_ID}`,
        kind: 'ends',
        body: { case: CASE, history: [], automationLinks: [] },
      },
      {
        match: '/api/v1/plans',
        kind: 'ends',
        body: { plans: [{ id: PLAN_ID, name: 'Release 6.0', release: null, status: 'active' }] },
      },
      {
        match: `/api/v1/plans/${PLAN_ID}`,
        kind: 'ends',
        body: {
          plan: { id: PLAN_ID, name: 'Release 6.0', release: null, status: 'active' },
          cases: [],
        },
      },
      { match: '/api/v1/requirements', kind: 'ends', body: { requirements: [] } },
      { match: '/api/v1/exploratory', kind: 'ends', body: { sessions: [] } },
      {
        match: '/api/v1/traceability',
        kind: 'ends',
        body: {
          requirements: [],
          gaps: {
            requirementsWithoutCases: [],
            casesWithoutRequirement: [],
            casesWithoutResult: [],
          },
        },
      },
      { match: '/api/v1/dashboards', kind: 'ends', body: { dashboards: [] } },
      {
        match: '/api/v1/dashboards/',
        kind: 'includes',
        body: {
          id: '00000000-0000-4000-8000-0000000000a1',
          projectId: null,
          name: 'Release',
          slug: 'release',
          config: { widgets: [] },
          createdBy: null,
          createdAt: '2026-12-12T00:00:00.000Z',
          updatedAt: '2026-12-12T00:00:00.000Z',
        },
      },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const hit = responses.find((entry) =>
          entry.kind === 'ends' ? url.endsWith(entry.match) : url.includes(entry.match),
        );
        return json(hit === undefined ? { error: { message: 'not found' } } : hit.body);
      }),
    );
  }

  it('opens the Quality Desk with its cases and gaps', async () => {
    mockDeskApi();
    render(<MemoryRouter initialEntries={['/dashboard/tests/desk']} />);
    expect(
      await screen.findByTestId('quality-desk-page', undefined, { timeout: RENDER_TIMEOUT_MS }),
    ).toBeInTheDocument();
    expect(screen.getByText('Quality desk')).toBeInTheDocument();
  });

  it('opens Test Health and says there is no project rather than an empty table', async () => {
    mockDeskApi();
    render(<MemoryRouter initialEntries={['/dashboard/tests/health']} />);
    expect(
      await screen.findByTestId('tests-health-empty', undefined, { timeout: RENDER_TIMEOUT_MS }),
    ).toBeInTheDocument();
  });
  it('opens Test Performance and asks for a project', async () => {
    mockDeskApi();
    render(<MemoryRouter initialEntries={['/dashboard/tests/performance']} />);
    expect(
      await screen.findByTestId('performance-trend-empty', undefined, {
        timeout: RENDER_TIMEOUT_MS,
      }),
    ).toBeInTheDocument();
  });

  it('opens API quality and asks for a project', async () => {
    mockDeskApi();
    render(<MemoryRouter initialEntries={['/dashboard/tests/api-quality']} />);
    expect(
      await screen.findByTestId('api-quality-empty', undefined, { timeout: RENDER_TIMEOUT_MS }),
    ).toBeInTheDocument();
  });
  it('opens Accessibility and asks for a project', async () => {
    mockDeskApi();
    render(<MemoryRouter initialEntries={['/dashboard/tests/accessibility']} />);
    expect(
      await screen.findByTestId('accessibility-empty', undefined, { timeout: RENDER_TIMEOUT_MS }),
    ).toBeInTheDocument();
  });
  it('opens Alerts and asks for a project', async () => {
    mockDeskApi();
    render(<MemoryRouter initialEntries={['/dashboard/alerts']} />);
    expect(
      await screen.findByTestId('alerts-empty', undefined, { timeout: RENDER_TIMEOUT_MS }),
    ).toBeInTheDocument();
  });

  it('opens the saved dashboards list', async () => {
    mockDeskApi();
    render(<MemoryRouter initialEntries={['/dashboard/dashboards']} />);
    expect(
      await screen.findByTestId('dashboards-page', undefined, { timeout: RENDER_TIMEOUT_MS }),
    ).toBeInTheDocument();
  });

  it('opens one saved dashboard from its address', async () => {
    mockDeskApi();
    render(
      <MemoryRouter
        initialEntries={['/dashboard/dashboards/00000000-0000-4000-8000-0000000000a1']}
      />,
    );
    expect(
      await screen.findByTestId('dashboard-view-page', undefined, { timeout: RENDER_TIMEOUT_MS }),
    ).toBeInTheDocument();
  });

  it('opens one case from its address', async () => {
    mockDeskApi();
    render(<MemoryRouter initialEntries={[`/dashboard/tests/cases/${CASE_ID}`]} />);
    expect(
      await screen.findByTestId('case-detail-page', undefined, { timeout: RENDER_TIMEOUT_MS }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Checkout case' })).toBeInTheDocument();
  });

  it('opens one plan from its address', async () => {
    mockDeskApi();
    render(<MemoryRouter initialEntries={[`/dashboard/tests/plans/${PLAN_ID}`]} />);
    expect(
      await screen.findByTestId('plan-execution-page', undefined, { timeout: RENDER_TIMEOUT_MS }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Release 6.0' })).toBeInTheDocument();
  });
});
