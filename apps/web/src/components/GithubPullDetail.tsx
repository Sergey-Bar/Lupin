import React from 'react';
import {
  ArrowRight,
  Badge,
  Button,
  CircleAlert,
  CircleCheck,
  ExternalLink,
  GitBranch,
  Timer,
} from '@lupin/ui';
import type { GithubPullItem } from '@lupin/shared-contracts';
import { subjectOfPull, type ActionKind, type Subject } from '../lib/github-actions.js';
import { adviceOf, gatesOf, primaryActionOf, statusOf, type Gate } from '../lib/github-view.js';
import { formatDateTime, formatNumber, formatRelative } from '../lib/intl.js';
import { Bdi, UserText } from './Bidi.js';
import { ACTION_LABEL } from './GithubActionDialog.js';
import { RowActions } from './GithubActionControls.js';

const GATE_ICON = { success: CircleCheck, danger: CircleAlert, warning: Timer, outline: null };
const GATE_TEXT = {
  success: 'text-success',
  danger: 'text-danger',
  warning: 'text-warning',
  outline: 'text-fg-muted',
} as const;
/** The rail on a gate's leading edge: the verdict at a glance, before the words are read. */
const GATE_RAIL = {
  success: 'bg-success',
  danger: 'bg-danger',
  warning: 'bg-warning',
  outline: 'bg-border-strong',
} as const;

function GateRow({ gate }: { gate: Gate }): React.ReactElement {
  const Icon = GATE_ICON[gate.tone];
  return (
    <div
      data-tone={gate.tone}
      className="relative flex min-w-0 flex-col gap-1.5 overflow-hidden rounded-xl bg-fg/5 py-2.5 ps-4 pe-3 text-sm"
    >
      <span
        aria-hidden="true"
        className={`absolute inset-y-0 start-0 w-1 ${GATE_RAIL[gate.tone]}`}
      />
      <span className="flex items-center gap-1.5 text-xs text-fg-muted">
        <span className={GATE_TEXT[gate.tone]}>
          {Icon === null ? (
            <span aria-hidden="true" className="inline-block w-3.5 text-center">
              –
            </span>
          ) : (
            <Icon size={14} aria-hidden="true" />
          )}
        </span>
        {gate.name}
      </span>
      <span className="font-medium leading-snug">{gate.label}</span>
    </div>
  );
}

/** Additions and deletions as one bar, so the size of a change is seen before it is read. */
function ChangeBar({ additions, deletions }: { additions: number; deletions: number }) {
  const total = additions + deletions;
  const added = total === 0 ? 0 : Math.round((additions / total) * 100);
  return (
    <div className="flex flex-col gap-1">
      <div
        aria-hidden="true"
        className="flex h-2 w-full overflow-hidden rounded-full bg-surface-muted"
      >
        <div className="bg-success" style={{ width: `${String(added)}%` }} />
        <div className="bg-danger" style={{ width: `${String(total === 0 ? 0 : 100 - added)}%` }} />
      </div>
      <span className="text-sm tabular-nums">
        <span className="text-success">+{formatNumber(additions)}</span>{' '}
        <span className="text-danger">−{formatNumber(deletions)}</span>
      </span>
    </div>
  );
}

/**
 * Everything the dashboard knows about one pull request, in the order a reader decides: what it
 * is, whether it can merge and what stands in the way, where it comes from, who is involved,
 * how big it is, and what can be done. No `<li>` in here: `j` / `k` walk every `li` on the page.
 */
export function PullDetail({
  item,
  now,
  operator,
  onPick,
}: {
  item: GithubPullItem;
  now: Date;
  operator: boolean;
  onPick: (kind: ActionKind, subject: Subject) => void;
}): React.ReactElement {
  const subject = subjectOfPull(item);
  const status = statusOf(item);
  const primary = primaryActionOf(item);
  const gates = gatesOf(item);
  return (
    <article data-testid="pull-detail" className="flex min-h-0 flex-1 flex-col gap-3">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
          <Bdi className="tabular-nums">
            {item.repository}#{String(item.number)}
          </Bdi>
          <Badge variant={status.tone}>{status.headline}</Badge>
        </div>
        <h2 className="m-0 text-lg font-semibold leading-snug text-balance">
          <PullTitle item={item} />
        </h2>
        <p className="m-0 text-sm leading-relaxed text-fg-muted">{adviceOf(item)}</p>
      </header>

      <PullGates gates={gates} />
      <PullOperatorActions
        operator={operator}
        primary={primary}
        subject={subject}
        item={item}
        onPick={onPick}
      />
      <PullBranches item={item} />

      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 text-sm">
        <dt className="text-fg-muted">Author</dt>
        <dd className="m-0">{item.author === null ? '—' : <Bdi>{item.author}</Bdi>}</dd>
        <dt className="text-fg-muted">Opened</dt>
        <dd className="m-0">
          <time dateTime={item.openedAt} title={formatDateTime(new Date(item.openedAt))}>
            {formatRelative(item.openedAt, now)}
          </time>
          <span className="text-fg-muted">
            {' '}
            · active {formatRelative(item.lastActivityAt, now)}
          </span>
        </dd>
        <dt className="text-fg-muted">Reviewers</dt>
        <dd className="m-0 flex flex-wrap gap-1">
          <PullReviewers reviewers={item.requestedReviewers} />
        </dd>
        <dt className="text-fg-muted">Labels</dt>
        <dd className="m-0 flex flex-wrap gap-1">
          <PullLabels labels={item.labels} />
        </dd>
        <dt className="text-fg-muted">Changes</dt>
        <dd className="m-0">
          <ChangeBar additions={item.additions} deletions={item.deletions} />
        </dd>
      </dl>
    </article>
  );
}

function PullTitle({ item }: { item: GithubPullItem }): React.ReactElement {
  if (item.htmlUrl === null) return <UserText>{item.title}</UserText>;
  return (
    <a
      href={item.htmlUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open ${item.repository}#${String(item.number)} on GitHub`}
      className="inline-flex items-start gap-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
    >
      <UserText>{item.title}</UserText>
      <ExternalLink size={14} aria-hidden="true" className="mt-1.5 shrink-0 text-fg-muted" />
    </a>
  );
}

function PullGates({ gates }: { gates: readonly Gate[] }): React.ReactElement | null {
  if (gates.length === 0) return null;
  return (
    <div role="group" aria-label="Merge readiness" className="grid grid-cols-3 gap-2">
      {gates.map((gate) => (
        <GateRow key={gate.name} gate={gate} />
      ))}
    </div>
  );
}

function PullOperatorActions({
  operator,
  primary,
  subject,
  item,
  onPick,
}: {
  operator: boolean;
  primary: ReturnType<typeof primaryActionOf>;
  subject: Subject;
  item: GithubPullItem;
  onPick: (kind: ActionKind, subject: Subject) => void;
}): React.ReactElement | null {
  if (!operator) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {primary === null ? null : (
        <Button
          variant={primary === 'merge' ? 'default' : 'outline'}
          aria-label={`${ACTION_LABEL[primary]} ${item.repository}#${String(item.number)}`}
          onClick={() => onPick(primary, subject)}
        >
          {ACTION_LABEL[primary]}
        </Button>
      )}
      <RowActions subject={subject} onPick={onPick} />
    </div>
  );
}

function PullBranches({ item }: { item: GithubPullItem }): React.ReactElement {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <GitBranch size={16} aria-hidden="true" className="text-fg-muted" />
      {item.headBranch === null ? (
        <span className="text-fg-muted">Unknown branch</span>
      ) : (
        <Bdi className="min-w-0 break-all tabular-nums">{item.headBranch}</Bdi>
      )}
      <ArrowRight size={14} aria-hidden="true" className="text-fg-muted rtl:-scale-x-100" />
      <Bdi className="tabular-nums">{item.baseBranch ?? 'default branch'}</Bdi>
    </div>
  );
}

function PullReviewers({ reviewers }: { reviewers: readonly string[] }): React.ReactElement {
  if (reviewers.length === 0) return <span className="text-fg-muted">None requested</span>;
  return (
    <>
      {reviewers.map((reviewer) => (
        <Badge key={reviewer} variant="outline">
          <Bdi>{reviewer}</Bdi>
        </Badge>
      ))}
    </>
  );
}

function PullLabels({ labels }: { labels: readonly string[] }): React.ReactElement {
  if (labels.length === 0) return <span className="text-fg-muted">None</span>;
  return (
    <>
      {labels.map((label) => (
        <Badge key={label} variant="secondary">
          <UserText>{label}</UserText>
        </Badge>
      ))}
    </>
  );
}
