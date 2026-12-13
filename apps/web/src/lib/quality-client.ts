import {
  QualityIndexHistorySchema,
  QualityIndexSchema,
  QualityPortfolioSchema,
  type QualityIndex,
  type QualityIndexHistory,
  type QualityPortfolio,
} from '@lupin/shared-contracts';
import { parse } from './qa-client.js';

/**
 * The Quality Index for one project, parsed against the server's own contract.
 *
 * The response carries all six dimensions whether or not this install measured them; the
 * page renders `unknown` for the ones it did not, so a missing reading is never a zero.
 */
export async function getQualityIndex(
  projectId: string,
  days = 7,
  fetcher: typeof fetch = fetch,
): Promise<QualityIndex> {
  const path = `/api/v1/quality/index?projectId=${encodeURIComponent(projectId)}&days=${String(
    Math.trunc(days),
  )}`;
  const response = await fetcher(path, { credentials: 'same-origin' });
  return parse(response, QualityIndexSchema, path);
}

/** The daily composite since a window began, for the Home trend. */
export async function getQualityIndexHistory(
  projectId: string,
  days = 30,
  window = '7d',
  fetcher: typeof fetch = fetch,
): Promise<QualityIndexHistory> {
  const path = `/api/v1/quality/index/history?projectId=${encodeURIComponent(
    projectId,
  )}&days=${String(Math.trunc(days))}&window=${encodeURIComponent(window)}`;
  const response = await fetcher(path, { credentials: 'same-origin' });
  return parse(response, QualityIndexHistorySchema, path);
}

/** Every project's composite, with the best and worst measured project named. */
export async function getQualityPortfolio(
  days = 7,
  fetcher: typeof fetch = fetch,
): Promise<QualityPortfolio> {
  const path = `/api/v1/quality/portfolio?days=${String(Math.trunc(days))}`;
  const response = await fetcher(path, { credentials: 'same-origin' });
  return parse(response, QualityPortfolioSchema, path);
}
