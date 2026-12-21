import {
  ConversationDetailSchema,
  ConversationViewSchema,
  ConversationsResponseSchema,
  MessageViewSchema,
  type ConversationView,
  type MessageBody,
  type MessageView,
} from '@lupin/shared-contracts';
import { parse } from './qa-client.js';

/**
 * Saved conversations, from the browser. The Copilot panel restores the newest thread
 * and appends both turns, so a reload no longer begins from nothing.
 */
export interface ConversationClient {
  list(): Promise<ConversationView[]>;
  create(title?: string): Promise<ConversationView>;
  get(id: string): Promise<{ conversation: ConversationView; messages: MessageView[] }>;
  append(id: string, body: MessageBody): Promise<MessageView>;
}

export function createConversationClient(
  baseUrl = '',
  fetchImpl: typeof fetch = fetch,
): ConversationClient {
  const request = (path: string, method: 'GET' | 'POST', body?: unknown) =>
    fetchImpl(`${baseUrl}${path}`, {
      method,
      credentials: 'include',
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
  return {
    list: async () => {
      const path = '/api/v1/conversations';
      const parsed = await parse(await request(path, 'GET'), ConversationsResponseSchema, path);
      return parsed.conversations;
    },
    create: async (title) => {
      const path = '/api/v1/conversations';
      return parse(
        await request(path, 'POST', title === undefined ? {} : { title }),
        ConversationViewSchema,
        path,
      );
    },
    get: async (id) => {
      const path = `/api/v1/conversations/${encodeURIComponent(id)}`;
      return parse(await request(path, 'GET'), ConversationDetailSchema, path);
    },
    append: async (id, body) => {
      const path = `/api/v1/conversations/${encodeURIComponent(id)}/messages`;
      return parse(await request(path, 'POST', body), MessageViewSchema, path);
    },
  };
}
