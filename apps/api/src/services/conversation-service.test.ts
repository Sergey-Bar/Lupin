import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '@lupin/db';
import { listConversations } from './conversation-service.js';

/**
 * The conversation list counts messages in one grouped statement.
 *
 * The service's own documentation said it did, and it did not: it read every message row in
 * the workspace and counted in JavaScript, so opening the copilot's conversation list read
 * the whole chat history rather than one row per conversation. The statements are counted
 * here against the real schema on PGlite, because a query-shape claim that is not measured
 * is the same claim the documentation got wrong.
 */
const drizzleDirectory = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  path.resolve(process.cwd(), '../../packages/db/drizzle'),
);

function readMigrations(): string {
  const journal = JSON.parse(
    readFileSync(path.join(drizzleDirectory, 'meta', '_journal.json'), 'utf8'),
  ) as { entries: Array<{ idx: number; tag: string }> };
  return journal.entries
    .slice()
    .sort((left, right) => left.idx - right.idx)
    .map((entry) =>
      readFileSync(path.join(drizzleDirectory, `${entry.tag}.sql`), 'utf8')
        .split('--> statement-breakpoint')
        .map((statement) => statement.trim())
        .filter(Boolean)
        .join(';\n'),
    )
    .join(';\n');
}

let client: PGlite;
let db: ReturnType<typeof drizzle<typeof schema>>;
const statements: string[] = [];

beforeAll(async () => {
  client = new PGlite();
  await client.exec(readMigrations());
  const inner = drizzle(client, { schema });
  db = inner;
  const originalQuery = client.query.bind(client);
  const originalExec = client.exec.bind(client);
  client.query = ((...args: Parameters<typeof originalQuery>) => {
    statements.push(String(args[0]));
    return originalQuery(...args);
  }) as typeof originalQuery;
  client.exec = ((sql: Parameters<typeof originalExec>[0]) => {
    statements.push(String(sql));
    return originalExec(sql);
  }) as typeof originalExec;

  const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute));
  await db.insert(schema.workspaces).values({
    id: 'w1',
    name: 'Workspace',
    configPath: '/tmp/config',
    createdAt: at(0),
  });
  await db.insert(schema.conversations).values([
    { id: 'conv-a', workspaceId: 'w1', title: 'A', createdAt: at(1), updatedAt: at(3) },
    { id: 'conv-b', workspaceId: 'w1', title: 'B', createdAt: at(2), updatedAt: at(2) },
  ]);
  await db.insert(schema.messages).values([
    {
      id: 'm1',
      conversationId: 'conv-a',
      workspaceId: 'w1',
      role: 'user',
      content: '1',
      createdAt: at(1),
    },
    {
      id: 'm2',
      conversationId: 'conv-a',
      workspaceId: 'w1',
      role: 'assistant',
      content: '2',
      createdAt: at(2),
    },
    {
      id: 'm3',
      conversationId: 'conv-a',
      workspaceId: 'w1',
      role: 'user',
      content: '3',
      createdAt: at(3),
    },
    {
      id: 'm4',
      conversationId: 'conv-b',
      workspaceId: 'w1',
      role: 'user',
      content: '4',
      createdAt: at(2),
    },
  ]);
});

afterAll(async () => {
  await client.close();
});

describe('listConversations', () => {
  it('counts in one grouped statement and orders by the latest turn', async () => {
    statements.length = 0;
    const views = await listConversations({ db, workspaceId: 'w1' });
    expect(views.map((view) => [view.id, view.messageCount])).toEqual([
      ['conv-a', 3],
      ['conv-b', 1],
    ]);
    // Two statements: the conversations, then their counts. The second is grouped, so the
    // number of rows it returns is the number of conversations, not the number of messages.
    expect(statements).toHaveLength(2);
    expect(statements[1]).toMatch(/count\(/i);
    expect(statements[1]).toMatch(/group by/i);
  });
});
