import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAlertsApi } from './alerts.js';

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the alerts route api', () => {
  it('reads each list with the project id it is given', async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        urls.push(url);
        if (url.includes('/api/v1/alert-rules')) return json({ rules: [] });
        if (url.includes('/api/v1/alert-events')) return json({ events: [] });
        return json({ error: { message: 'not found' } });
      }),
    );
    const { result } = renderHook(() => useAlertsApi());
    expect(await result.current.rules('p-1')).toEqual([]);
    expect(await result.current.events('p-1')).toEqual({ events: [], truncated: false });
    expect(urls).toHaveLength(2);
    expect(urls.every((url) => url.includes('projectId=p-1'))).toBe(true);
  });
});
