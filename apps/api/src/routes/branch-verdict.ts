import { Hono } from 'hono';
import { z } from 'zod/v4';
import { BranchVerdictRequestSchema } from '@lupin/shared-contracts';
import { branchVerdictPayload, type BranchVerdictEntry } from '../services/health-integrations.js';
import { invalidRequest } from '../http/invalid-request.js';
import { callerOf, requireRole, type CallerResolver } from '../http/roles.js';
import { audit } from '../services/access-service.js';
import {
  readBranchVerdict,
  readBranchVerdictPortfolio,
  recordBranchVerdict,
  type BranchVerdictDeps,
  type BranchVerdictPortfolioQuery,
} from '../services/branch-verdict-service.js';
import type { ProjectRow } from '../services/health-findings.js';

/**
 * The branch-verdict API.
 *
 * `POST` is the CI caller's write: it validates and stores the changed-file snapshot, then
 * evaluates and returns the answer in one request. Both `GET`s evaluate the stored snapshot
 * again, because the policy and the evidence are read now — a verdict is never a stored
 * answer that can drift from what it describes.
 */
export interface BranchVerdictRouteOptions {
  deps: BranchVerdictDeps & { listProjects: () => Promise<ProjectRow[]> };
  access: CallerResolver;
}

const Commit = z.string().regex(/^[0-9a-f]{7,64}$/iu);
const ProjectQuerySchema = z.object({
  branch: z.string().trim().min(1).max(255),
  commit: Commit,
  base: z.string().trim().min(1).max(255).optional(),
});
const PortfolioQuerySchema = z.object({
  branch: z.string().trim().min(1).max(255),
  commit: Commit,
  repoPath: z.string().trim().min(1).max(2_000).optional(),
  pullRequest: z.coerce.number().int().min(1).optional(),
});

export function createBranchVerdictRoutes(options: BranchVerdictRouteOptions): Hono {
  const app = new Hono();
  const operator = requireRole('operator', options.access);
  const viewer = requireRole('viewer', options.access);

  app.post('/api/v1/projects/:id/branch-verdict', operator, async (context) => {
    const projectId = context.req.param('id') ?? '';
    const body = await context.req.json().catch(() => null);
    const verdict = await recordBranchVerdict(options.deps, projectId, body);
    const parsedBody = BranchVerdictRequestSchema.safeParse(body);
    const entry: BranchVerdictEntry = {
      projectName: await options.deps.projectNameFor(projectId),
      verdict,
    };
    const githubPayload = branchVerdictPayload(
      verdict.commit,
      [entry],
      parsedBody.success ? parsedBody.data.pullRequest : undefined,
    );
    await audit(options.deps, {
      actor: (await callerOf(context, options.access)).actor,
      action: 'project.branch-verdict.evaluate',
      resourceType: 'project',
      resourceId: projectId,
      details: {
        branch: verdict.branch,
        commit: verdict.commit,
        verdict: verdict.verdict,
        changedFiles: verdict.impact.files.length,
        unknown: verdict.impact.unknown,
      },
    });
    return context.json({ ...verdict, githubPayload });
  });

  app.get('/api/v1/projects/:id/branch-verdict', viewer, async (context) => {
    const parsed = ProjectQuerySchema.safeParse(context.req.query());
    if (!parsed.success) {
      return invalidRequest(context, 'Name the branch and commit', parsed.error.issues);
    }
    return context.json(
      await readBranchVerdict(options.deps, context.req.param('id') ?? '', {
        branch: parsed.data.branch,
        commit: parsed.data.commit,
      }),
    );
  });

  app.get('/api/v1/branch-verdict', viewer, async (context) => {
    const parsed = PortfolioQuerySchema.safeParse(context.req.query());
    if (!parsed.success) {
      return invalidRequest(context, 'Name the branch and commit', parsed.error.issues);
    }
    const query: BranchVerdictPortfolioQuery = {
      branch: parsed.data.branch,
      commit: parsed.data.commit,
      ...(parsed.data.repoPath === undefined ? {} : { repoPath: parsed.data.repoPath }),
    };
    const portfolio = await readBranchVerdictPortfolio(options.deps, query);
    const entries: BranchVerdictEntry[] = await Promise.all(
      portfolio.projects.map(async (verdict) => ({
        projectName: await options.deps.projectNameFor(verdict.projectId),
        verdict,
      })),
    );
    return context.json({
      ...portfolio,
      githubPayload: branchVerdictPayload(portfolio.commit, entries, parsed.data.pullRequest),
    });
  });

  return app;
}
