import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Alerts, type AlertsApi } from './Alerts.js';

const PROJECT = '00000000-0000-4000-8000-0000000000a1';
const RULE = {
  id: '00000000-0000-4000-8000-0000000000b1',
  projectId: PROJECT,
  name: 'below target',
  metric: 'quality.composite',
  comparator: 'above' as const,
  threshold: 70,
  window: '7d',
  enabled: true,
  createdAt: '2026-12-14T00:00:00.000Z',
  updatedAt: '2026-12-14T00:00:00.000Z',
};

function api(overrides: Partial<AlertsApi> = {}): AlertsApi {
  return {
    rules: async () => [RULE],
    events: async () => ({
      truncated: false,
      events: [
        {
          id: '00000000-0000-4000-8000-0000000000c1',
          ruleId: RULE.id,
          projectId: PROJECT,
          value: 61,
          firedAt: '2026-12-14T00:00:00.000Z',
          resolvedAt: null,
        },
      ],
    }),
    create: vi.fn(async () => RULE),
    ...overrides,
  };
}

describe('the alerts screen', () => {
  it('lists rules and transitions, including an open one', async () => {
    render(<Alerts api={api()} projectId={PROJECT} />);
    expect(await screen.findByTestId('alerts-page')).toBeTruthy();
    expect(screen.getByTestId('alert-rules').textContent).toContain('below target');
    expect(screen.getByTestId('alert-rules').textContent).toContain('above 70');
    expect(screen.getByTestId('alert-events').textContent).toContain('open');
  });

  it('adds a rule and reloads the list', async () => {
    const create = vi.fn(async () => RULE);
    const rules = vi.fn(async () => [RULE]);
    render(<Alerts api={api({ create, rules })} projectId={PROJECT} />);
    await screen.findByTestId('alerts-page');
    expect(rules).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'new rule' } });
    fireEvent.change(screen.getByLabelText('Fires when the index is'), {
      target: { value: 'below' },
    });
    fireEvent.change(screen.getByLabelText('Fires when the index is'), {
      target: { value: 'above' },
    });
    fireEvent.change(screen.getByLabelText('Threshold'), { target: { value: '55' } });
    fireEvent.click(screen.getByTestId('alert-rule-submit'));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({
        projectId: PROJECT,
        name: 'new rule',
        comparator: 'above',
        threshold: 55,
      }),
    );
    await waitFor(() => expect(rules).toHaveBeenCalledTimes(2));
  });

  it('says it could not read the alerts', async () => {
    render(
      <Alerts
        api={api({
          rules: async () => {
            throw new Error('the API is down');
          },
        })}
        projectId={PROJECT}
      />,
    );
    expect((await screen.findByTestId('alerts-unread')).textContent).toContain('the API is down');
  });

  it('asks for a project when none is chosen', async () => {
    render(<Alerts api={api()} projectId={undefined} />);
    expect(await screen.findByTestId('alerts-empty')).toBeInTheDocument();
  });
});

describe('the alerts screen edge states', () => {
  it('refuses a threshold that is not a number', async () => {
    const create = vi.fn(async () => RULE);
    render(<Alerts api={api({ create })} projectId={PROJECT} />);
    await screen.findByTestId('alerts-page');
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'bad' } });
    fireEvent.change(screen.getByLabelText('Threshold'), { target: { value: 'abc' } });
    fireEvent.click(screen.getByTestId('alert-rule-submit'));
    expect((await screen.findByRole('alert')).textContent).toContain('must be a number');
    expect(create).not.toHaveBeenCalled();
  });

  it('shows a refused create', async () => {
    render(
      <Alerts
        api={api({
          create: async () => {
            throw new Error('the operator guard refused');
          },
        })}
        projectId={PROJECT}
      />,
    );
    await screen.findByTestId('alerts-page');
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'bad' } });
    fireEvent.click(screen.getByTestId('alert-rule-submit'));
    expect((await screen.findByRole('alert')).textContent).toContain('the operator guard refused');
  });

  it('adds a below rule when the comparator is changed', async () => {
    const create = vi.fn(async () => RULE);
    render(<Alerts api={api({ create })} projectId={PROJECT} />);
    await screen.findByTestId('alerts-page');
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'low' } });
    fireEvent.change(screen.getByLabelText('Fires when the index is'), {
      target: { value: 'below' },
    });
    fireEvent.click(screen.getByTestId('alert-rule-submit'));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'low', comparator: 'below' }),
      ),
    );
  });

  it('says there is no rule and shows a resolved transition', async () => {
    render(
      <Alerts
        api={api({
          rules: async () => [],
          events: async () => ({
            truncated: false,
            events: [
              {
                id: '00000000-0000-4000-8000-0000000000c2',
                ruleId: RULE.id,
                projectId: PROJECT,
                value: 80,
                firedAt: '2026-12-13T00:00:00.000Z',
                resolvedAt: '2026-12-14T00:00:00.000Z',
              },
            ],
          }),
        })}
        projectId={PROJECT}
      />,
    );
    expect((await screen.findByTestId('alert-rules')).textContent).toContain('No alert rule');
    expect(screen.getByTestId('alert-events').textContent).toContain('resolved 2026-12-14');
  });
});

describe('the alerts screen remaining states', () => {
  it('shows a disabled rule and no transitions', async () => {
    render(
      <Alerts
        api={api({
          rules: async () => [{ ...RULE, enabled: false }],
          events: async () => ({ events: [], truncated: false }),
        })}
        projectId={PROJECT}
      />,
    );
    expect((await screen.findByTestId('alert-rules')).textContent).toContain('off');
    expect(screen.getByTestId('alert-events').textContent).toContain('No transition yet');
  });

  it('says the list is the most recent page when the server cut it', async () => {
    render(
      <Alerts
        api={api({ events: async () => ({ events: [], truncated: true }) })}
        projectId={PROJECT}
      />,
    );
    expect((await screen.findByTestId('alerts-page')).textContent).toContain(
      'most recent transitions',
    );
  });

  it('reports an events read that failed', async () => {
    render(
      <Alerts
        api={api({
          events: async () => {
            throw new Error('the events API is down');
          },
        })}
        projectId={PROJECT}
      />,
    );
    expect((await screen.findByTestId('alerts-unread')).textContent).toContain(
      'the events API is down',
    );
  });
});

describe('the alerts screen non-Error failure', () => {
  it('shows a plain rejection as its text', async () => {
    render(
      <Alerts api={api({ create: () => Promise.reject('plain refusal') })} projectId={PROJECT} />,
    );
    await screen.findByTestId('alerts-page');
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'x' } });
    fireEvent.click(screen.getByTestId('alert-rule-submit'));
    expect((await screen.findByRole('alert')).textContent).toContain('plain refusal');
  });
});
