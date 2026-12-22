import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, ne } from 'drizzle-orm';
import { modelConfig, type ModelConfigRow } from '@lupin/db';
import type { ModelProfile, ModelProfileBody, ModelProfilePatch } from '@lupin/shared-contracts';
import { DomainError, ErrorCode } from '../errors/domain-error.js';
import type { ProjectRegistryServiceOptions } from './project-registry-service.js';

/**
 * Per-workspace model profiles: named provider configurations with an approval before
 * selection.
 *
 * `model_config` is the one table for this (plan Q3 / I1). Several profiles may exist per
 * workspace; the partial unique index `model_config_one_active_idx` makes "one active"
 * a property of the database, not a promise the service keeps. Only an `approved` profile
 * can be activated, and every edit returns it to `pending` so the approved configuration
 * cannot drift from the saved one.
 *
 * `activeModelProfile` is the one reader the gateway and the UI share. It asks for
 * `active = true AND status = 'approved'` and the caller's workspace, never by id.
 */
export interface ModelProfileOptions {
  db: ProjectRegistryServiceOptions['db'];
  workspaceId: string;
  now?: () => Date;
  newId?: () => string;
}

const NOT_FOUND = 'No such model profile';

function notFound(): never {
  throw new DomainError(ErrorCode.NOT_FOUND, NOT_FOUND);
}

function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: unknown; cause?: { code?: unknown } } | null)?.code;
  const cause = (error as { cause?: { code?: unknown } } | null)?.cause?.code;
  return code === '23505' || cause === '23505';
}

export function profileView(row: ModelConfigRow): ModelProfile {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    provider: row.provider as ModelProfile['provider'],
    model: row.model,
    endpoint: row.endpoint,
    temperature: row.temperature,
    maxTokens: row.maxTokens,
    systemPrompt: row.systemPrompt,
    status: row.status as ModelProfile['status'],
    active: row.active,
    zeroDataRetention: row.zeroDataRetention,
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    reviewNote: row.reviewNote,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: row.updatedBy,
  };
}

async function rowOf(options: ModelProfileOptions, id: string): Promise<ModelConfigRow> {
  const [row] = await options.db
    .select()
    .from(modelConfig)
    .where(and(eq(modelConfig.workspaceId, options.workspaceId), eq(modelConfig.id, id)))
    .limit(1);
  if (row === undefined) notFound();
  return row;
}

async function assertNameFree(
  options: ModelProfileOptions,
  name: string,
  exceptId?: string,
): Promise<void> {
  const filters = [eq(modelConfig.workspaceId, options.workspaceId), eq(modelConfig.name, name)];
  if (exceptId !== undefined) filters.push(ne(modelConfig.id, exceptId));
  const [existing] = await options.db
    .select({ id: modelConfig.id })
    .from(modelConfig)
    .where(and(...filters))
    .limit(1);
  if (existing !== undefined) {
    throw new DomainError(ErrorCode.CONFLICT, `A model profile named "${name}" already exists.`, {
      details: { field: 'name' },
    });
  }
}

export async function listModelProfiles(options: ModelProfileOptions): Promise<ModelProfile[]> {
  const rows = await options.db
    .select()
    .from(modelConfig)
    .where(eq(modelConfig.workspaceId, options.workspaceId))
    .orderBy(desc(modelConfig.active), asc(modelConfig.name));
  return rows.map(profileView);
}

export async function getModelProfile(
  options: ModelProfileOptions,
  id: string,
): Promise<ModelProfile> {
  return profileView(await rowOf(options, id));
}

export async function createModelProfile(
  options: ModelProfileOptions,
  body: ModelProfileBody,
  actor: string,
): Promise<ModelProfile> {
  const now = options.now?.() ?? new Date();
  const id = options.newId?.() ?? randomUUID();
  try {
    const [row] = await options.db
      .insert(modelConfig)
      .values({
        id,
        workspaceId: options.workspaceId,
        name: body.name,
        provider: body.provider,
        model: body.model,
        endpoint: body.endpoint,
        temperature: body.temperature ?? 0.7,
        maxTokens: body.maxTokens ?? 4096,
        systemPrompt: body.systemPrompt ?? null,
        status: 'pending',
        active: false,
        zeroDataRetention: body.zeroDataRetention,
        createdBy: actor,
        createdAt: now,
        updatedBy: actor,
        updatedAt: now,
      })
      .returning();
    if (row === undefined) throw new Error('the model profile insert returned no row');
    return profileView(row);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new DomainError(
        ErrorCode.CONFLICT,
        `A model profile named "${body.name}" already exists.`,
        {
          details: { field: 'name' },
        },
      );
    }
    throw error;
  }
}

export async function updateModelProfile(
  options: ModelProfileOptions,
  id: string,
  patch: ModelProfilePatch,
  actor: string,
): Promise<ModelProfile> {
  const existing = await rowOf(options, id);
  if (patch.name !== undefined && patch.name !== existing.name) {
    await assertNameFree(options, patch.name, id);
  }
  const now = options.now?.() ?? new Date();
  // Any edit returns an approved profile to pending and deactivates it: approval is of
  // the exact configuration that was reviewed, not of the row's id.
  const [row] = await options.db
    .update(modelConfig)
    .set({
      ...patch,
      status: 'pending',
      active: false,
      approvedBy: null,
      approvedAt: null,
      reviewNote: null,
      updatedBy: actor,
      updatedAt: now,
    })
    .where(and(eq(modelConfig.workspaceId, options.workspaceId), eq(modelConfig.id, id)))
    .returning();
  if (row === undefined) notFound();
  return profileView(row);
}

export async function deleteModelProfile(options: ModelProfileOptions, id: string): Promise<void> {
  await rowOf(options, id);
  await options.db
    .delete(modelConfig)
    .where(and(eq(modelConfig.workspaceId, options.workspaceId), eq(modelConfig.id, id)));
}

export async function approveModelProfile(
  options: ModelProfileOptions,
  id: string,
  actor: string,
  note?: string,
): Promise<ModelProfile> {
  await rowOf(options, id);
  const now = options.now?.() ?? new Date();
  const [row] = await options.db
    .update(modelConfig)
    .set({
      status: 'approved',
      approvedBy: actor,
      approvedAt: now,
      reviewNote: note ?? null,
      updatedBy: actor,
      updatedAt: now,
    })
    .where(and(eq(modelConfig.workspaceId, options.workspaceId), eq(modelConfig.id, id)))
    .returning();
  if (row === undefined) notFound();
  return profileView(row);
}

export async function rejectModelProfile(
  options: ModelProfileOptions,
  id: string,
  actor: string,
  reason: string,
): Promise<ModelProfile> {
  await rowOf(options, id);
  const now = options.now?.() ?? new Date();
  const [row] = await options.db
    .update(modelConfig)
    .set({
      status: 'rejected',
      active: false,
      approvedBy: null,
      approvedAt: null,
      reviewNote: reason,
      updatedBy: actor,
      updatedAt: now,
    })
    .where(and(eq(modelConfig.workspaceId, options.workspaceId), eq(modelConfig.id, id)))
    .returning();
  if (row === undefined) notFound();
  return profileView(row);
}

export async function activateModelProfile(
  options: ModelProfileOptions,
  id: string,
  actor: string,
): Promise<ModelProfile> {
  const existing = await rowOf(options, id);
  if (existing.status !== 'approved') {
    throw new DomainError(ErrorCode.CONFLICT, 'Only an approved model profile can be active.', {
      details: { fix: 'Approve the profile before activating it.' },
    });
  }
  const now = options.now?.() ?? new Date();
  const updated = await options.db.transaction(async (tx) => {
    await tx
      .update(modelConfig)
      .set({ active: false, updatedBy: actor, updatedAt: now })
      .where(
        and(
          eq(modelConfig.workspaceId, options.workspaceId),
          eq(modelConfig.active, true),
          ne(modelConfig.id, id),
        ),
      );
    const [row] = await tx
      .update(modelConfig)
      .set({ active: true, updatedBy: actor, updatedAt: now })
      .where(and(eq(modelConfig.workspaceId, options.workspaceId), eq(modelConfig.id, id)))
      .returning();
    if (row === undefined) notFound();
    return row;
  });
  return profileView(updated);
}

/**
 * The one active-profile reader: the gateway and the screen both ask this, never the
 * table directly. Only an approved, active row of the caller's workspace is returned.
 */
export async function activeModelProfile(
  db: ProjectRegistryServiceOptions['db'],
  workspaceId: string,
): Promise<ModelProfile | null> {
  const [row] = await db
    .select()
    .from(modelConfig)
    .where(
      and(
        eq(modelConfig.workspaceId, workspaceId),
        eq(modelConfig.active, true),
        eq(modelConfig.status, 'approved'),
      ),
    )
    .limit(1);
  return row === undefined ? null : profileView(row);
}
