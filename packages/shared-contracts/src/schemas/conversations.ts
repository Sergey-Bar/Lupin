/**
 * Conversations domain schemas — Zod v4
 *
 * Covers conversation lifecycle and message contracts for the
 * Lupin AI assistant and unified platform chat.
 */
import { z } from 'zod/v4';

// ---------------------------------------------------------------------------
// Conversation
// ---------------------------------------------------------------------------

export const ConversationSchema = z.object({
  id: z.string(),
  title: z.string().optional(),
  flowTemplateId: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Conversation = z.infer<typeof ConversationSchema>;

// ---------------------------------------------------------------------------
// ConversationMessage
// ---------------------------------------------------------------------------

export const ConversationMessageRoleSchema = z.enum(['user', 'assistant', 'system', 'tool']);
export type ConversationMessageRole = z.infer<typeof ConversationMessageRoleSchema>;

export const ConversationMessageSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  role: ConversationMessageRoleSchema,
  content: z.string(),
  toolCallId: z.string().optional(),
  toolName: z.string().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  createdAt: z.string(),
});
export type ConversationMessage = z.infer<typeof ConversationMessageSchema>;

// ---------------------------------------------------------------------------
// ConversationCreateRequest
// ---------------------------------------------------------------------------

export const ConversationCreateRequestSchema = z.object({
  title: z.string().optional(),
  flowTemplateId: z.string().optional(),
  systemPrompt: z.string().optional(),
  initialMessage: z.string().optional(),
});
export type ConversationCreateRequest = z.infer<typeof ConversationCreateRequestSchema>;

// ---------------------------------------------------------------------------
// Saved-conversation API shapes (QA OS W6). The schemas above describe the
// domain; these are the request and read shapes the API serialises.
// ---------------------------------------------------------------------------

export const CONVERSATION_ROLES = ConversationMessageRoleSchema.options;

export const ConversationBodySchema = z.object({
  title: z.string().min(1).max(200).nullable().optional(),
});
export type ConversationBody = z.infer<typeof ConversationBodySchema>;

export const ConversationViewSchema = z.object({
  id: z.string().min(1),
  title: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  messageCount: z.number().int().nonnegative(),
});
export type ConversationView = z.infer<typeof ConversationViewSchema>;
export const ConversationsResponseSchema = z.object({
  conversations: z.array(ConversationViewSchema),
});

export const MessageBodySchema = z.object({
  role: ConversationMessageRoleSchema,
  content: z.string().min(1).max(32_000),
  toolCallId: z.string().max(200).nullable().optional(),
  toolName: z.string().max(200).nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type MessageBody = z.infer<typeof MessageBodySchema>;

export const MessageViewSchema = z.object({
  id: z.string().min(1),
  role: ConversationMessageRoleSchema,
  content: z.string(),
  createdAt: z.string(),
});
export type MessageView = z.infer<typeof MessageViewSchema>;

export const ConversationDetailSchema = z.object({
  conversation: ConversationViewSchema,
  messages: z.array(MessageViewSchema),
});
export type ConversationDetail = z.infer<typeof ConversationDetailSchema>;
