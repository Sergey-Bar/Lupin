import { describe, expect, it } from 'vitest';
import type { ConversationView, MessageView } from '@lupin/shared-contracts';
import { createConversationClient } from './conversation-client.js';

const view: ConversationView = {
  id: 'c1',
  title: 'Earlier',
  createdAt: '2026-12-19T10:00:00.000Z',
  updatedAt: '2026-12-19T10:01:00.000Z',
  messageCount: 1,
};
const message: MessageView = {
  id: 'm1',
  role: 'user',
  content: 'hello',
  createdAt: '2026-12-19T10:00:00.000Z',
};

function json(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response;
}

describe('conversation client', () => {
  it('lists, creates with and without a title, reads and appends', async () => {
    const calls: string[] = [];
    const client = createConversationClient('https://lupin.example', (async (input, init) => {
      const url = String(input);
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url.endsWith('/messages')) return json(message);
      if (url.includes('/conversations/')) return json({ conversation: view, messages: [message] });
      if (init?.method === 'POST') return json(view);
      return json({ conversations: [view] });
    }) as typeof fetch);

    expect(await client.list()).toEqual([view]);
    expect(await client.create()).toEqual(view);
    expect(await client.create('Title')).toEqual(view);
    expect(await client.get('c 1')).toEqual({ conversation: view, messages: [message] });
    expect(await client.append('c1', { role: 'user', content: 'hello' })).toEqual(message);
    expect(calls).toEqual([
      'GET https://lupin.example/api/v1/conversations',
      'POST https://lupin.example/api/v1/conversations',
      'POST https://lupin.example/api/v1/conversations',
      'GET https://lupin.example/api/v1/conversations/c%201',
      'POST https://lupin.example/api/v1/conversations/c1/messages',
    ]);
  });
});
