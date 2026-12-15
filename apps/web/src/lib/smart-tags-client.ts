import { SmartTaggedTestsSchema, type SmartTaggedTests } from '@lupin/shared-contracts';
import { parse } from './qa-client.js';

/** Smart tags for one project, parsed against the server's contract. */
export async function getSmartTags(
  projectId: string,
  days = 7,
  fetcher: typeof fetch = fetch,
): Promise<SmartTaggedTests> {
  const path = `/api/v1/tests/smart-tags?projectId=${encodeURIComponent(projectId)}&days=${String(
    Math.trunc(days),
  )}`;
  const response = await fetcher(path, { credentials: 'same-origin' });
  return parse(response, SmartTaggedTestsSchema, path);
}
