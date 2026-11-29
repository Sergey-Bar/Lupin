import { Hono, type Context } from 'hono';
import { and, desc, eq, inArray, lt } from 'drizzle-orm';
import { runCampaigns, runs } from '@lupin/db';
import {
  CAMPAIGN_PRESET_SUITES,
  CampaignPlanItemSchema,
  CampaignPresetSchema,
  StartCampaignBodySchema,
  campaignSuiteFor,
  type Campaign,
  type CampaignChild,
  type CampaignPlanItem,
} from '@lupin/shared-contracts';
import { aggregateCampaign, campaignChildVerdict } from '@lupin/reporting';
import { DomainError, ErrorCode } from '../errors/domain-error.js';
import { callerOf, requireRole, type CallerResolver } from '../http/roles.js';
import { audit } from '../services/access-service.js';
import {
  getProject,
  listCommands,
  type ProjectRegistryServiceOptions,
} from '../services/project-registry-service.js';
import { resolveCommand, type ResolvedCommand } from '../services/repo-scan-service.js';

/**
 * "Run everything", over the commands the repository already declares.
 *
 * The route never accepts an argv. It scans the project's registry, orders the commands by
 * the published preset (`CAMPAIGN_PRESET_SUITES`), and starts each through the same
 * `startRun` the Launch page uses. A `commandIds` body narrows or reorders that plan; an id
 * the scan does not name is a 400, because a campaign that ran a command nobody declared is
 * exactly the hole this closed.
 */
export interface CampaignRouteOptions extends ProjectRegistryServiceOptions {
  access: CallerResolver;
  startRun: (input: {
    projectId: string;
    commandId: string;
    command: ResolvedCommand;
    idempotencyKey: string;
    timeoutMs?: number;
  }) => Promise<{ runId: string; jobId: string; phase: string }>;
}

type CampaignRow = typeof runCampaigns.$inferSelect;

/**
 * A campaign is a plan a person confirms, not a batch API. The cap keeps the start request,
 * the association update and the child read inside a statement the planner can handle; a
 * repository that declares more commands than this runs them as two campaigns.
 */
const MAX_COMMANDS = 200;
const MAX_PAGE = 50;

function assertCap(count: number, message: string): void {
  if (count <= MAX_COMMANDS) return;
  throw new DomainError(ErrorCode.INVALID_REQUEST_BODY, message, {
    details: { fix: 'Split the work into more than one campaign.' },
  });
}

function repeatedIds(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const repeated: string[] = [];
  for (const id of ids) {
    if (seen.has(id)) repeated.push(id);
    else seen.add(id);
  }
  return repeated;
}

function planFromIds(
  preset: 'tests' | 'everything',
  byId: ReadonlyMap<string, Awaited<ReturnType<typeof listCommands>>[number]>,
  commandIds: readonly string[],
): CampaignPlanItem[] {
  assertCap(
    commandIds.length,
    `A campaign runs at most ${String(MAX_COMMANDS)} commands; this request names ${String(commandIds.length)}.`,
  );
  const unknown = commandIds.filter((id) => !byId.has(id));
  if (unknown.length > 0) {
    throw new DomainError(
      ErrorCode.INVALID_REQUEST_BODY,
      `These commands are not in this repository's scan: ${unknown.join(', ')}.`,
      { details: { fix: 'Rescan the project, then send ids the scan published.' } },
    );
  }
  const repeated = repeatedIds(commandIds);
  if (repeated.length > 0) {
    throw new DomainError(
      ErrorCode.INVALID_REQUEST_BODY,
      `A command can appear once in a campaign, and ${repeated.join(', ')} repeats.`,
      {
        details: {
          fix: 'Send each command id once; the plan already runs every command in its suite.',
        },
      },
    );
  }
  const suites = new Set<string>(CAMPAIGN_PRESET_SUITES[preset]);
  return commandIds.map((id) => {
    const command = byId.get(id) as NonNullable<ReturnType<typeof byId.get>>;
    const suite = campaignSuiteFor(command);
    if (!suites.has(suite)) {
      throw new DomainError(
        ErrorCode.INVALID_REQUEST_BODY,
        `The ${preset} preset does not include ${suite} (${id}).`,
        {
          details: {
            fix: 'Use the everything preset, or send only ids the tests preset covers.',
          },
        },
      );
    }
    return {
      suite,
      commandId: command.id,
      argv: command.argv,
      category: command.category,
      evidence: command.evidence,
    };
  });
}

function planFromPreset(
  preset: 'tests' | 'everything',
  commands: readonly Awaited<ReturnType<typeof listCommands>>[number][],
): CampaignPlanItem[] {
  const ordered = CAMPAIGN_PRESET_SUITES[preset].flatMap((suite) =>
    commands
      .filter((command) => campaignSuiteFor(command) === suite)
      .map((command) => ({
        suite,
        commandId: command.id,
        argv: command.argv,
        category: command.category,
        evidence: command.evidence,
      })),
  );
  assertCap(
    ordered.length,
    `This repository declares ${String(ordered.length)} commands for the ${preset} preset; a campaign runs at most ${String(MAX_COMMANDS)}.`,
  );
  return ordered;
}

function planFor(
  preset: 'tests' | 'everything',
  commands: readonly Awaited<ReturnType<typeof listCommands>>[number][],
  commandIds: readonly string[] | undefined,
): CampaignPlanItem[] {
  if (commandIds === undefined) return planFromPreset(preset, commands);
  const byId = new Map(commands.map((command) => [command.id, command]));
  return planFromIds(preset, byId, commandIds);
}
function commandIdOf(configuration: unknown): string | null {
  if (typeof configuration !== 'object' || configuration === null) return null;
  const value = (configuration as { commandId?: unknown }).commandId;
  return typeof value === 'string' ? value : null;
}

interface ChildRunRow {
  readonly id: string;
  readonly status: string;
  readonly configuration: unknown;
  readonly finishedAt: Date | null;
}

/**
 * One campaign from its row and its children.
 *
 * The child verdict is the shared {@link campaignChildVerdict}, and a finished campaign's
 * `finishedAt` is the latest child finish â€” never its own creation time, which is when the
 * plan started and not when the answer existed.
 */
function campaignFrom(row: CampaignRow, childRuns: readonly ChildRunRow[]): Campaign {
  const byCommand = new Map<string, ChildRunRow>();
  for (const run of childRuns) {
    const commandId = commandIdOf(run.configuration);
    if (commandId !== null) byCommand.set(commandId, run);
  }
  const planned = CampaignPlanItemSchema.array().parse(row.plan);
  const children: CampaignChild[] = planned.map((item) => {
    const run = byCommand.get(item.commandId);
    return {
      commandId: item.commandId,
      suite: item.suite,
      runId: run?.id ?? null,
      status: run?.status ?? null,
      verdict: run === undefined ? null : campaignChildVerdict(run.status),
    };
  });
  const aggregate = aggregateCampaign(planned, children);
  const finishedAt =
    aggregate.verdict === 'passed' || aggregate.verdict === 'failed'
      ? (childRuns
          .map((run) => run.finishedAt)
          .filter((value): value is Date => value !== null)
          .sort((left, right) => right.getTime() - left.getTime())[0]
          ?.toISOString() ?? null)
      : null;
  return {
    id: row.id,
    projectId: row.projectId,
    preset: row.preset,
    planned,
    children,
    verdict: aggregate.verdict,
    reason: aggregate.reason,
    startedAt: row.createdAt.toISOString(),
    finishedAt,
    window: 'campaign',
    dataAge: null,
  };
}

async function toCampaign(options: CampaignRouteOptions, row: CampaignRow): Promise<Campaign> {
  const childRuns = await options.db
    .select({
      id: runs.id,
      status: runs.status,
      configuration: runs.configuration,
      finishedAt: runs.finishedAt,
    })
    .from(runs)
    .where(and(eq(runs.workspaceId, options.workspaceId), eq(runs.campaignId, row.id)));
  return campaignFrom(row, childRuns);
}

export function createCampaignRoutes(options: CampaignRouteOptions): Hono {
  const app = new Hono();
  const operator = requireRole('operator', options.access);
  const viewer = requireRole('viewer', options.access);

  // The plan a preset would run, from the one planner. Registered before `/:campaignId` so
  // `plan` is not read as a campaign id.
  app.get('/api/v1/projects/:id/campaigns/plan', viewer, async (context) => {
    const preset = CampaignPresetSchema.safeParse(context.req.query('preset'));
    if (!preset.success) {
      throw new DomainError(ErrorCode.INVALID_REQUEST_BODY, 'Invalid campaign preset', {
        details: { fix: 'Send ?preset=tests or ?preset=everything.' },
      });
    }
    const project = await getProject(options, context.req.param('id') ?? '');
    const planned = planFor(preset.data, await listCommands(options, project.id), undefined);
    return context.json({ preset: preset.data, planned });
  });

  app.post('/api/v1/projects/:id/campaigns', operator, async (context: Context) => {
    const projectId = context.req.param('id') ?? '';
    const project = await getProject(options, projectId);
    const parsed = StartCampaignBodySchema.safeParse(await context.req.json().catch(() => null));
    if (!parsed.success) {
      throw new DomainError(ErrorCode.INVALID_REQUEST_BODY, 'Invalid campaign request', {
        details: { issues: parsed.error.issues, fix: 'Send { preset, commandIds? }.' },
      });
    }
    const commands = await listCommands(options, project.id);
    const plan = planFor(parsed.data.preset, commands, parsed.data.commandIds);
    if (plan.length === 0) {
      throw new DomainError(
        ErrorCode.INVALID_REQUEST_BODY,
        'This repository declares no command the campaign could run, so nothing was started.',
        {
          details: {
            fix: 'Scan the project (or add a test script), then run everything again.',
            repository: project.repoPath,
          },
        },
      );
    }

    const actor = (await callerOf(context, options.access)).actor;
    const [created] = await options.db
      .insert(runCampaigns)
      .values({
        workspaceId: options.workspaceId,
        projectId: project.id,
        preset: parsed.data.preset,
        plan,
        commandIds: plan.map((item) => item.commandId),
        createdBy: actor,
      })
      .returning();
    if (created === undefined) {
      throw new DomainError(ErrorCode.INTERNAL, 'The campaign could not be written.');
    }

    await audit(options, {
      actor,
      action: 'project.campaign.start',
      resourceType: 'project',
      resourceId: project.id,
      details: {
        campaignId: created.id,
        preset: parsed.data.preset,
        suites: [...new Set(plan.map((item) => item.suite))],
      },
    });

    // Children are started after the campaign is written, so a start that fails leaves the
    // campaign readable as `unknown` rather than disappearing with the request. Starts run
    // together, and the association is one update for the whole plan, so the 202 does not
    // wait on one round-trip per command.
    const started = await Promise.all(
      plan.map(async (item, index) => {
        try {
          const command = resolveCommand(item.commandId, commands, null);
          if (project.repoPath !== null) command.repository = project.repoPath;
          const run = await options.startRun({
            projectId: project.id,
            commandId: command.id,
            command,
            idempotencyKey: `${created.id}:${String(index)}:${command.id}`,
            timeoutMs: command.timeoutMs,
          });
          return run.runId;
        } catch {
          // The plan is already recorded; the campaign reads `unknown` from the missing child.
          return null;
        }
      }),
    );
    const runIds = started.filter((id): id is string => id !== null).slice(0, MAX_COMMANDS);
    if (runIds.length > 0) {
      await options.db
        .update(runs)
        .set({ campaignId: created.id })
        .where(
          and(
            eq(runs.workspaceId, options.workspaceId),
            inArray(runs.id, runIds.slice(0, MAX_COMMANDS)),
          ),
        );
    }

    const campaign = await toCampaign(options, created);
    return context.json(campaign, 202);
  });

  // A campaign id is unique in the workspace, so a link needs no project segment. This is
  // what makes `/dashboard/runs/campaign/<id>` work from a bookmark whose stored project
  // scope has since moved on.
  app.get('/api/v1/campaigns/:campaignId', viewer, async (context) => {
    const campaignId = context.req.param('campaignId') ?? '';
    const [row] = await options.db
      .select()
      .from(runCampaigns)
      .where(
        and(eq(runCampaigns.id, campaignId), eq(runCampaigns.workspaceId, options.workspaceId)),
      )
      .limit(1);
    if (row === undefined) {
      throw new DomainError(ErrorCode.NOT_FOUND, 'No campaign with that id in this workspace.');
    }
    return context.json(await toCampaign(options, row));
  });

  app.get('/api/v1/projects/:id/campaigns/:campaignId', viewer, async (context) => {
    const projectId = context.req.param('id') ?? '';
    const campaignId = context.req.param('campaignId') ?? '';
    const [row] = await options.db
      .select()
      .from(runCampaigns)
      .where(
        and(
          eq(runCampaigns.id, campaignId),
          eq(runCampaigns.workspaceId, options.workspaceId),
          eq(runCampaigns.projectId, projectId),
        ),
      )
      .limit(1);
    if (row === undefined) {
      throw new DomainError(ErrorCode.NOT_FOUND, 'No campaign with that id in this project.');
    }
    return context.json(await toCampaign(options, row));
  });

  app.get('/api/v1/projects/:id/campaigns', viewer, async (context) => {
    const projectId = context.req.param('id') ?? '';
    await getProject(options, projectId);
    const limit = Math.min(MAX_PAGE, Math.max(1, Number(context.req.query('limit') ?? 20) || 20));
    const cursor = context.req.query('cursor');
    const rows = await options.db
      .select()
      .from(runCampaigns)
      .where(
        and(
          eq(runCampaigns.workspaceId, options.workspaceId),
          eq(runCampaigns.projectId, projectId),
          ...(cursor === undefined || cursor === ''
            ? []
            : [lt(runCampaigns.createdAt, new Date(cursor))]),
        ),
      )
      .orderBy(desc(runCampaigns.createdAt))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    // One query for the whole page's children, not one per card.
    const pageIds = page.map((row) => row.id).slice(0, MAX_PAGE);
    const childRuns =
      pageIds.length === 0
        ? []
        : await options.db
            .select({
              id: runs.id,
              status: runs.status,
              configuration: runs.configuration,
              finishedAt: runs.finishedAt,
              campaignId: runs.campaignId,
            })
            .from(runs)
            .where(
              and(
                eq(runs.workspaceId, options.workspaceId),
                inArray(runs.campaignId, pageIds.slice(0, MAX_PAGE)),
              ),
            );
    const childrenByCampaign = new Map<string, ChildRunRow[]>();
    for (const run of childRuns) {
      if (run.campaignId === null) continue;
      const list = childrenByCampaign.get(run.campaignId) ?? [];
      list.push(run);
      childrenByCampaign.set(run.campaignId, list);
    }
    const campaigns = page.map((row) => campaignFrom(row, childrenByCampaign.get(row.id) ?? []));
    return context.json({
      campaigns,
      nextCursor: rows.length > limit ? (page.at(-1)?.createdAt.toISOString() ?? null) : null,
    });
  });

  return app;
}
