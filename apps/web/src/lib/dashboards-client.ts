import {
  DashboardViewSchema,
  DashboardsResponseSchema,
  type DashboardView,
} from '@lupin/shared-contracts';
import { QaApiError, parse } from './qa-client.js';

/** Saved dashboards (QA OS W6). */
export async function getDashboards(fetcher: typeof fetch = fetch): Promise<DashboardView[]> {
  const path = '/api/v1/dashboards';
  return (
    await parse(await fetcher(path, { credentials: 'same-origin' }), DashboardsResponseSchema, path)
  ).dashboards;
}

/**
 * One dashboard; `null` when the install answers 404. A deleted dashboard is an absent page,
 * not a read failure — the empty state says so, and the error state stays for a real failure.
 */
export async function getDashboard(
  id: string,
  fetcher: typeof fetch = fetch,
): Promise<DashboardView | null> {
  const path = `/api/v1/dashboards/${encodeURIComponent(id)}`;
  try {
    return await parse(
      await fetcher(path, { credentials: 'same-origin' }),
      DashboardViewSchema,
      path,
    );
  } catch (error) {
    if (error instanceof QaApiError && error.status === 404) return null;
    throw error;
  }
}
