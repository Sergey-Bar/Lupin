import React from 'react';
import { Skeleton } from '@lupin/ui';
import type { QualityPortfolio } from '@lupin/shared-contracts';
import { useResource } from '../hooks/useResource.js';

/**
 * The workspace's Quality Index, project by project (QA OS W2).
 *
 * The best and worst are the best and worst *measured* projects; a project the window did not
 * measure is listed as `unknown` and is never named worst, because an absent reading is not a
 * zero and ranking it would reward not being measured.
 */
export type QualityPortfolioSource = () => Promise<QualityPortfolio | null>;

export function QualityPortfolioSummary({
  load,
}: {
  load: QualityPortfolioSource;
}): React.ReactElement | null {
  const portfolio = useResource(() => load(), [load]);
  if (portfolio.status === 'loading') {
    return <Skeleton data-testid="quality-portfolio-loading" className="h-24 w-full" />;
  }
  if (portfolio.status === 'error') {
    return (
      <p data-testid="quality-portfolio-unread" role="status" className="text-sm text-fg-muted">
        Lupin could not read the portfolio index ({portfolio.message}).
      </p>
    );
  }
  const value = portfolio.value;
  if (value === null || value.projects.length === 0) return null;
  const nameOf = (projectId: string | null): string | null =>
    projectId === null
      ? null
      : (value.projects.find((project) => project.projectId === projectId)?.name ?? null);
  return (
    <section
      aria-label="Quality index across projects"
      data-testid="quality-portfolio"
      className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4"
    >
      <h2 className="text-base font-semibold">Across projects</h2>
      <p className="text-sm">
        Best: {nameOf(value.best) ?? 'not measured'} | Worst:{' '}
        {nameOf(value.worst) ?? 'not measured'}
      </p>
      <ul className="flex flex-col gap-1 text-sm text-fg-muted">
        {value.projects.map((project) => (
          <li key={project.projectId}>
            {project.name}:{' '}
            {project.composite === null ? 'unknown' : `${project.composite.toFixed(1)} / 100`}
          </li>
        ))}
      </ul>
    </section>
  );
}
