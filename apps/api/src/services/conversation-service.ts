import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq } from 'drizzle-orm';
import { conversations, messages } from '@lupin/db';
import type {
  ConversationBody,
  ConversationDetail,
  ConversationView,
  MessageBody,
  MessageView,
} from '@lupin/shared-contracts';
import { DomainError, ErrorCode } from '../errors/domain-error.js';
import type { ProjectRegistryServiceOptions } from './project-registry-service.js';

/**
 * Saved copilot conversations (QA OS W6).
 *
 * Every statement carries `workspace_id`; a conversation from another workspace is a 404, and
 * a message takes its workspace from the conversation rather than from the caller. The message
 * count is one grouped query rather than a subquery per row, so a list of fifty conversations
 * is two queries.
 */
type Options = Pick<ProjectRegistryServiceOptions, 'db' | 'workspaceId'>;

function viewOf(row: typeof conversations.$inferSelect, messageCount: number): ConversationView {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    messageCount,
  };
}

async function conversationOf(
  options: Options,
  id: string,
): Promise<typeof conversations.$inferSelect> {
  const [row] = await options.db
    .select()
    .from(conversations)
    .where(and(eq(conversations.workspaceId, options.workspaceId), eq(conversations.id, id)))
    .limit(1);
  if (row === undefined) throw new DomainError(ErrorCode.NOT_FOUND, 'No such conversation');
  return row;
}

export async function listConversations(options: Options): Promise<ConversationView[]> {
  const rows = await options.db
    .select()
    .from(conversations)
    .where(eq(conversations.workspaceId, options.workspaceId))
    .orderBy(desc(conversations.updatedAt));
  const counts = new Map<string, number>();
  for (const row of await options.db
    .select({ conversationId: messages.conversationId, messages: count() })
    .from(messages)
    .where(eq(messages.workspaceId, options.workspaceId))
    .groupBy(messages.conversationId)) {
    counts.set(row.conversationId, row.messages);
  }
  return rows.map((row) => viewOf(row, counts.get(row.id) ?? 0));
}

export async function createConversation(
  options: Options,
  body: ConversationBody,
): Promise<ConversationView> {
  const now = new Date();
  const [row] = await options.db
    .insert(conversations)
    .values({
      id: randomUUID(),
      workspaceId: options.workspaceId,
      title: body.title ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  if (row === undefined) throw new Error('the conversation insert returned no row');
  return viewOf(row, 0);
}

export async function getConversation(options: Options, id: string): Promise<ConversationDetail> {
  const conversation = await conversationOf(options, id);
  const rows = await options.db
    .select()
    .from(messages)
    .where(and(eq(messages.workspaceId, options.workspaceId), eq(messages.conversationId, id)))
    .orderBy(asc(messages.createdAt));
  const messageViews: MessageView[] = rows.map((row) => ({
    id: row.id,
    role: row.role as MessageView['role'],
    content: row.content,
    createdAt: row.createdAt.toISOString(),
  }));
  return { conversation: viewOf(conversation, messageViews.length), messages: messageViews };
}

export async function appendMessage(
  options: Options,
  id: string,
  body: MessageBody,
): Promise<MessageView> {
  const conversation = await conversationOf(options, id);
  const now = new Date();
  const [row] = await options.db
    .insert(messages)
    .values({
      id: randomUUID(),
      conversationId: conversation.id,
      workspaceId: conversation.workspaceId,
      role: body.role,
      content: body.content,
      toolCallId: body.toolCallId ?? null,
      toolName: body.toolName ?? null,
      metadata: body.metadata ?? null,
      createdAt: now,
    })
    .returning();
  if (row === undefined) throw new Error('the message insert returned no row');
  await options.db
    .update(conversations)
    .set({ updatedAt: now })
    .where(eq(conversations.id, conversation.id));
  return {
    id: row.id,
    role: row.role as MessageView['role'],
    content: row.content,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function deleteConversation(options: Options, id: string): Promise<void> {
  await conversationOf(options, id);
  await options.db
    .delete(conversations)
    .where(and(eq(conversations.workspaceId, options.workspaceId), eq(conversations.id, id)));
}
