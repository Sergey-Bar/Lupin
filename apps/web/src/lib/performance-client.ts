import {
  TestPerformanceResponseSchema,
  type TestPerformanceResponse,
} from '@lupin/shared-contracts';
import { parse } from './qa-client.js';

/**
 * Per-test duration percentiles and regressions (QA OS W5). The server computes them over the
 * window and the one before it; this parses the answer against the contract.
 */
export async function getPerformanceTrend(
  projectId: string,
  days = 7,
  fetcher: typeof fetch = fetch,
): Promise<TestPerformanceResponse> {
  const path = `/api/v1/tests/performance?projectId=${encodeURIComponent(projectId)}&days=${String(
    Math.trunc(days),
  )}`;
  return parse(
    await fetcher(path, { credentials: 'same-origin' }),
    TestPerformanceResponseSchema,
    path,
  );
}
