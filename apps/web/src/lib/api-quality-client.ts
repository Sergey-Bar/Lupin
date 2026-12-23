import { ApiQualitySchema, type ApiQuality } from '@lupin/shared-contracts';
import { parse } from './qa-client.js';

/** API collection pass rates and response times (QA OS W5). */
export async function getApiQuality(
  projectId: string,
  days = 7,
  fetcher: typeof fetch = fetch,
): Promise<ApiQuality> {
  const path = `/api/v1/tests/api-quality?projectId=${encodeURIComponent(projectId)}&days=${String(
    Math.trunc(days),
  )}`;
  return parse(await fetcher(path, { credentials: 'same-origin' }), ApiQualitySchema, path);
}
