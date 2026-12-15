import {
  AlertEventsResponseSchema,
  AlertRuleViewSchema,
  AlertRulesResponseSchema,
  type AlertEventView,
  type AlertRuleView,
} from '@lupin/shared-contracts';
import { parse } from './qa-client.js';

/** Alert rules and transition events for one project (QA OS W6). */
export async function getAlertRules(
  projectId: string,
  fetcher: typeof fetch = fetch,
): Promise<AlertRuleView[]> {
  const path = `/api/v1/alert-rules?projectId=${encodeURIComponent(projectId)}`;
  return (
    await parse(await fetcher(path, { credentials: 'same-origin' }), AlertRulesResponseSchema, path)
  ).rules;
}

export async function getAlertEvents(
  projectId: string,
  fetcher: typeof fetch = fetch,
): Promise<AlertEventView[]> {
  const path = `/api/v1/alert-events?projectId=${encodeURIComponent(projectId)}`;
  return (
    await parse(
      await fetcher(path, { credentials: 'same-origin' }),
      AlertEventsResponseSchema,
      path,
    )
  ).events;
}

export async function createAlertRule(
  body: {
    projectId: string;
    name: string;
    comparator: 'above' | 'below';
    threshold: number;
  },
  fetcher: typeof fetch = fetch,
): Promise<AlertRuleView> {
  const response = await fetcher('/api/v1/alert-rules', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...body, window: '7d', enabled: true }),
  });
  return parse(response, AlertRuleViewSchema, '/api/v1/alert-rules');
}
