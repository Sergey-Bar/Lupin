import React from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Button, Status } from '@lupin/ui';
import type { Campaign, StartCampaignBody } from '@lupin/shared-contracts';
import { EmptyState, ErrorState, LoadingState } from '@lupin/ui';
import { PageFrame, PageHeader, Panel } from '../../components/kit.js';
import { useResource } from '../../hooks/useResource.js';
import type { QaClient } from '../../lib/qa-client.js';
import { campaignPath, runDetailPath } from '../../route-manifest.js';

/**
 * One "run everything" answer.
 *
 * The verdict at the top is the server's, derived from the child runs. The table is the
 * per-suite breakdown, failed suites first; a suite with no run says so rather than showing
 * a colour that could be read as "still coming". Retry starts a new campaign for exactly the
 * failed commands, through the same server route the first one used.
 */
export function CampaignPage({ id, qa }: { id: string; qa: QaClient }): React.ReactElement {
  const navigate = useNavigate();
  const [retrying, setRetrying] = React.useState(false);
  const [retryError, setRetryError] = React.useState<string | null>(null);
  // By the campaign's own id: a bookmark does not carry the project, and a stored scope that
  // has moved on must not turn a valid link into a 404.
  const resource = useResource<Campaign>(async () => qa.getCampaignById(id), [qa, id]);

  if (resource.status === 'loading') return <LoadingState label="Reading the campaign…" />;
  if (resource.status === 'error') {
    return <ErrorState title="The campaign could not be read" description={resource.message} />;
  }
  const campaign = resource.value;
  const planOrder = new Map(campaign.planned.map((item, index) => [item.commandId, index]));
  const ordered = [...campaign.children].sort((left, right) => {
    const rank = (verdict: string | null): number =>
      verdict === 'failed' ? 0 : verdict === 'running' ? 1 : verdict === 'passed' ? 3 : 2;
    return (
      rank(left.verdict) - rank(right.verdict) ||
      (planOrder.get(left.commandId) ?? Number.MAX_SAFE_INTEGER) -
        (planOrder.get(right.commandId) ?? Number.MAX_SAFE_INTEGER)
    );
  });
  const failed = campaign.children.filter((child) => child.verdict === 'failed');

  const retry = async (): Promise<void> => {
    setRetrying(true);
    setRetryError(null);
    try {
      const body: StartCampaignBody = {
        preset: campaign.preset,
        commandIds: failed.map((child) => child.commandId),
      };
      const next = await qa.startCampaign(campaign.projectId, body);
      await navigate({
        to: campaignPath(next.id),
        search: { project: next.projectId },
      });
    } catch (caught) {
      setRetryError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setRetrying(false);
    }
  };

  return (
    <PageFrame data-testid="campaign-page">
      <PageHeader
        title="Campaign"
        subtitle={`${String(campaign.planned.length)} suites · ${campaign.preset}`}
        actions={
          failed.length > 0 ? (
            <Button variant="outline" onClick={() => void retry()} disabled={retrying}>
              Retry failed
            </Button>
          ) : null
        }
      />
      {retryError === null ? null : (
        <p role="alert" className="text-sm text-danger">
          {retryError}
        </p>
      )}
      <Panel title="Verdict" className="mb-4">
        <div className="-mx-3 flex flex-wrap items-center gap-3 px-3">
          <Status state={campaign.verdict} size="lg" />
          <p className="min-w-0 flex-1 text-sm text-fg-muted">
            {campaign.reason ?? 'Every planned suite passed.'}
          </p>
          <span className="text-xs text-fg-muted">
            started {new Date(campaign.startedAt).toLocaleString()}
          </span>
        </div>
      </Panel>
      {ordered.length === 0 ? (
        <EmptyState title="No suites" description="This campaign planned no command." />
      ) : (
        <Panel title="Suites" className="min-h-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-start text-xs uppercase tracking-wide text-fg-muted">
                <th className="py-1 text-start">Suite</th>
                <th className="py-1 text-start">Status</th>
                <th className="py-1 text-start">Run</th>
              </tr>
            </thead>
            <tbody>
              {ordered.map((child) => (
                <tr key={child.commandId} className="border-t border-border-default">
                  <td className="py-1.5 text-fg">{child.suite}</td>
                  <td className="py-1.5">
                    <Status state={child.verdict ?? 'unknown'} />
                  </td>
                  <td className="py-1.5">
                    {child.runId === null ? (
                      <span className="text-fg-muted">no run</span>
                    ) : (
                      <a
                        className="rounded-sm text-accent underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
                        href={runDetailPath(child.runId)}
                      >
                        open
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </PageFrame>
  );
}
