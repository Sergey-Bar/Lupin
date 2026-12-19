import { z } from 'zod/v4';
import {
  HealthFindingSchema,
  MCP_WRITE_TOOL_NAMES,
  TriageFindingBodySchema,
  type McpWriteToolName,
} from '@lupin/shared-contracts';
import { DomainError, ErrorCode } from '../errors/domain-error.js';
import { audit } from '../services/access-service.js';
import { triageFinding } from '../services/repo-health-service.js';
import { allowed, type McpTool } from './tools.js';

/**
 * The opt-in MCP write tools.
 *
 * A write tool is listed only when the server scope carries `write` — which the route grants
 * only when `LUPIN_MCP_WRITE` is on and the caller is an operator or admin — and it still
 * applies the caller's project pin and writes an audit row beside the change. `triage_finding`
 * is the first: the HTTP route and the MCP tool call the same `triageFinding` service, so a
 * decision made by an assistant and one made in the dashboard cannot disagree.
 */
const TriageInput = z.object({
  projectId: z.string().uuid().describe('The project id, from list_projects.'),
  findingId: z.string().uuid().describe('The finding id, from list_findings.'),
  state: z
    .enum(['open', 'suppressed', 'accepted', 'false_positive'])
    .describe('The new state; reopening needs no reason, the others do.'),
  reason: z.string().trim().min(1).max(2000).optional().describe('Why this state was chosen.'),
  expiresAt: z.iso
    .datetime()
    .optional()
    .describe('Required for accepted: the date the acceptance is reviewed.'),
  owner: z.string().trim().min(1).max(200).nullable().optional().describe('The owner, or null.'),
});

const triageTool: McpTool = {
  name: 'triage_finding',
  title: 'Triage a finding',
  description:
    'Set a finding open, suppressed, accepted or false_positive with a reason (and an expiry for accepted). Requires LUPIN_MCP_WRITE and an operator or admin caller; audited.',
  input: TriageInput.shape,
  run: async (scope, args) => {
    if (scope.write === undefined) {
      throw new DomainError(
        ErrorCode.FORBIDDEN,
        'MCP write tools are not enabled: set LUPIN_MCP_WRITE and use an operator or admin caller',
      );
    }
    const parsed = TriageInput.parse(args);
    allowed(scope, parsed.projectId);
    const body = TriageFindingBodySchema.parse({
      state: parsed.state,
      ...(parsed.reason === undefined ? {} : { reason: parsed.reason }),
      ...(parsed.expiresAt === undefined ? {} : { expiresAt: parsed.expiresAt }),
      ...(parsed.owner === undefined ? {} : { owner: parsed.owner }),
    });
    const finding = await triageFinding(
      scope.health,
      parsed.projectId,
      parsed.findingId,
      body,
      scope.write.actor,
    );
    await audit(scope.health, {
      actor: scope.write.actor,
      action: 'mcp.finding.triage',
      resourceType: 'health_finding',
      resourceId: finding.id,
      details: {
        state: body.state,
        reason: body.reason ?? null,
        expiresAt: body.expiresAt ?? null,
        source: 'mcp',
      },
    });
    const value = HealthFindingSchema.parse(finding);
    return { summary: `Finding ${finding.id} is now ${finding.state}.`, value };
  },
};

export const MCP_WRITE_TOOLS: readonly McpTool[] = [triageTool];

export function isWriteTool(name: string): name is McpWriteToolName {
  return (MCP_WRITE_TOOL_NAMES as readonly string[]).includes(name);
}

export const writeToolNames = new Set<string>(MCP_WRITE_TOOL_NAMES);
