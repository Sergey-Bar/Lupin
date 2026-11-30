import React from 'react';
import { EmptyState, ErrorState, LoadingState, Status } from '@lupin/ui';
import type { BranchVerdict, BranchVerdictPortfolio, ImpactFile } from '@lupin/shared-contracts';
import { Bdi, UserText } from '../../components/Bidi.js';
import { PageFrame, PageHeader, Panel } from '../../components/kit.js';
import { useResource } from '../../hooks/useResource.js';
import type { QaClient } from '../../lib/qa-client.js';
import { runDetailPath } from '../../route-manifest.js';

const POLICY_SNIPPET = `{
  "health": {
    "branchVerdict": {
      "enabled": true
    }
  }
}`;

/**
 * One branch's pull-request answer.
 *
 * The page is the evidence behind the check: the aggregate verdict and its sentence, then each
 * enabled project with what decided its answer. A verdict is never drawn as a colour alone —
 * the word is there — and a project with no measured file says "not measured" rather than
 * leaving a row out.
 */
export function BranchPage({
  branch,
  commit,
  qa,
}: {
  branch: string;
  commit: string;
  qa: QaClient;
}): React.ReactElement {
  const resource = useResource<BranchVerdictPortfolio | null>(
    async () => (commit === '' ? null : qa.getBranchVerdict(branch, commit)),
    [qa, branch, commit],
  );

  if (resource.status === 'loading') return <LoadingState label="Reading the branch verdict…" />;
  if (resource.status === 'error') {
    return (
      <ErrorState title="The branch verdict could not be read" description={resource.message} />
    );
  }
  if (resource.value === null) {
    return (
      <PageFrame data-testid="branch-page">
        <PageHeader title="Branch verdict" subtitle={branch} />
        <EmptyState
          title="Name a commit"
          description="A branch has a verdict at every commit. Open this page with ?commit=<sha>; the check run and the comment link to the right one."
        />
      </PageFrame>
    );
  }
  const portfolio = resource.value;
  return (
    <PageFrame data-testid="branch-page">
      <PageHeader
        title="Branch verdict"
        subtitle={`${branch} · ${commit.slice(0, 12)}`}
        actions={<Status data-testid="branch-verdict" state={portfolio.verdict} size="lg" />}
      />
      <Panel title="Verdict" className="mb-4">
        <p data-testid="branch-reason" className="text-sm text-fg">
          {portfolio.reason}
        </p>
        {portfolio.verdict === 'not_configured' || portfolio.projects.length === 0 ? (
          <div className="mt-3 flex flex-col gap-2">
            <p className="max-w-measure text-sm text-fg-muted">
              The branch verdict is off until a project enables it. Add this to the repository’s{' '}
              <Bdi>lupin.config.json</Bdi>; the next check reads it.
            </p>
            <pre
              data-testid="branch-policy-snippet"
              className="overflow-auto rounded-md bg-surface-muted p-3 text-xs leading-relaxed text-fg"
            >
              <code>{POLICY_SNIPPET}</code>
            </pre>
          </div>
        ) : null}
      </Panel>
      {portfolio.projects.map((project) => (
        <ProjectVerdict key={project.projectId} verdict={project} />
      ))}
    </PageFrame>
  );
}

function ProjectVerdict({ verdict }: { verdict: BranchVerdict }): React.ReactElement {
  return (
    <Panel
      title={`Project ${verdict.projectId.slice(0, 8)}`}
      className="mb-4"
      action={<Status state={verdict.verdict} />}
    >
      <div className="flex flex-col gap-3">
        <p data-testid={`branch-reason-${verdict.projectId}`} className="text-sm text-fg">
          {verdict.reasons[0] ?? 'Every check passed.'}
        </p>
        <PendingLine verdict={verdict} />
        <VerdictFacts verdict={verdict} />
        <RunsLine verdict={verdict} />
        <MoreReasons verdict={verdict} />
        <CheckLink verdict={verdict} />
        <ImpactSection verdict={verdict} />
      </div>
    </Panel>
  );
}

function PendingLine({ verdict }: { verdict: BranchVerdict }): React.ReactElement | null {
  if (!verdict.pending) return null;
  const runId = verdict.tests.runIds[0];
  return (
    <p role="status" data-testid="branch-pending" className="text-sm text-fg-muted">
      Waiting on {verdict.tests.unfinished} run
      {verdict.tests.unfinished === 1 ? '' : 's'}
      {runId === undefined ? null : (
        <>
          {' ('}
          <a
            className="rounded-sm text-accent underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
            href={runDetailPath(runId)}
          >
            {runId}
          </a>
          {')'}
        </>
      )}
      .
    </p>
  );
}

function VerdictFacts({ verdict }: { verdict: BranchVerdict }): React.ReactElement {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
      <Fact label="Gate" value={verdict.gate.verdict ?? 'not evaluated'} />
      <Fact
        label="Tests"
        value={`${String(verdict.tests.total)} total · ${String(verdict.tests.failed)} failed · ${String(verdict.tests.flaky)} flaky`}
      />
      <Fact
        label="Changed lines"
        value={`${String(verdict.impact.uncovered)} uncovered · ${String(verdict.impact.unknown)} not measured`}
      />
      <Fact
        label="Policy"
        value={`${verdict.policy.source} · ${verdict.policy.hash.slice(0, 12)}…`}
      />
    </dl>
  );
}

function RunsLine({ verdict }: { verdict: BranchVerdict }): React.ReactElement | null {
  if (verdict.tests.failed === 0 && verdict.tests.flaky === 0) return null;
  return (
    <p className="max-w-measure text-sm text-fg-muted" data-testid="branch-runs">
      {String(verdict.tests.failed)} failed and {String(verdict.tests.flaky)} flaky in{' '}
      {verdict.tests.runIds.length === 0
        ? 'no recorded run'
        : verdict.tests.runIds.map((runId, index) => (
            <React.Fragment key={runId}>
              {index === 0 ? null : ', '}
              <a
                className="rounded-sm text-accent underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
                href={runDetailPath(runId)}
              >
                {runId}
              </a>
            </React.Fragment>
          ))}
      .
    </p>
  );
}

function MoreReasons({ verdict }: { verdict: BranchVerdict }): React.ReactElement | null {
  if (verdict.reasons.length <= 1) return null;
  return (
    <ul className="list-disc ps-5 text-sm text-fg-muted">
      {verdict.reasons.slice(1).map((reason) => (
        <li key={reason}>{reason}</li>
      ))}
    </ul>
  );
}

function CheckLink({ verdict }: { verdict: BranchVerdict }): React.ReactElement | null {
  if (verdict.github.checkRun === null) return null;
  return (
    <p className="max-w-measure text-sm">
      <a
        className="rounded-sm text-accent underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
        href={verdict.github.checkRun.detailsUrl ?? verdict.evidence.pagePath}
      >
        Open the check run
      </a>
    </p>
  );
}

function ImpactSection({ verdict }: { verdict: BranchVerdict }): React.ReactElement {
  const files = verdict.impact.files;
  if (files.length === 0) {
    return (
      <EmptyState
        title="No changed files"
        description="The change carried no file this verdict could measure."
      />
    );
  }
  return (
    <details className="rounded-md border border-border-default">
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
        Impact of {String(files.length)} changed file
        {files.length === 1 ? '' : 's'}
      </summary>
      <ImpactTable files={files} />
    </details>
  );
}
function Fact({ label, value }: { label: string; value: string }): React.ReactElement {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-xs uppercase tracking-wide text-fg-muted">{label}</dt>
      <dd className="truncate text-fg">
        <Bdi>{value}</Bdi>
      </dd>
    </div>
  );
}

const STATE_WORD: Record<ImpactFile['state'], string> = {
  covered: 'covered',
  partial: 'partly covered',
  uncovered: 'uncovered',
  unknown: 'not measured',
  not_applicable: 'not applicable',
};

function ImpactTable({ files }: { files: readonly ImpactFile[] }): React.ReactElement {
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">Changed files and whether their lines ran</caption>
      <thead>
        <tr className="text-start text-xs uppercase tracking-wide text-fg-muted">
          <th className="px-3 py-1 text-start">File</th>
          <th className="px-3 py-1 text-start">State</th>
          <th className="px-3 py-1 text-start">Lines</th>
          <th className="px-3 py-1 text-start">Why</th>
        </tr>
      </thead>
      <tbody>
        {files.map((file) => (
          <tr key={`${file.path}:${file.status}`} className="border-t border-border-default">
            <td className="px-3 py-1.5">
              <Bdi className="font-mono text-xs">{file.path}</Bdi>
              {file.tests.length === 0 ? null : (
                <ul className="mt-1 list-disc ps-4 text-xs text-fg-muted">
                  {file.tests.map((test) => (
                    <li key={test.id}>
                      <Bdi>{test.path}</Bdi> <span>({test.source})</span>
                    </li>
                  ))}
                </ul>
              )}
            </td>
            <td className="px-3 py-1.5">{STATE_WORD[file.state]}</td>
            <td className="px-3 py-1.5 font-mono text-xs">
              {String(file.coveredLines)}/{String(file.changedExecutableLines)}
            </td>
            <td className="px-3 py-1.5 text-fg-muted">
              <UserText>{file.reason}</UserText>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
