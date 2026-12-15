import { AccessibilitySummarySchema, type AccessibilitySummary } from '@lupin/shared-contracts';
import { parse } from './qa-client.js';

/** Accessibility findings for one project branch (QA OS W5). */
export async function getAccessibility(
  projectId: string,
  branch = 'main',
  fetcher: typeof fetch = fetch,
): Promise<AccessibilitySummary> {
  const path = `/api/v1/tests/accessibility?projectId=${encodeURIComponent(
    projectId,
  )}&branch=${encodeURIComponent(branch)}`;
  return parse(
    await fetcher(path, { credentials: 'same-origin' }),
    AccessibilitySummarySchema,
    path,
  );
}
