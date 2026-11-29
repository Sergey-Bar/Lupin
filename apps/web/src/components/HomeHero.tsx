import { isNothingYet } from '../lib/nothing-yet.js';
import React from 'react';
import { ArrowRight, Button, Hero, Skeleton, RefreshCw } from '@lupin/ui';
import { heroVerdict } from '../lib/hero.js';
import { useResource } from '../hooks/useResource.js';
import type { ReleaseReadinessCard } from '../lib/qa.js';

type HomeHeroProps = {
  load: (projectId: string | undefined) => Promise<ReleaseReadinessCard>;
  projectId: string | undefined;
  navigate: (to: string) => void;
};

export function NowHero(props: HomeHeroProps): React.ReactElement {
  const [attempt, setAttempt] = React.useState(0);
  return (
    <HomeHeroReading key={attempt} {...props} retry={() => setAttempt((value) => value + 1)} />
  );
}

function HomeHeroReading({
  load,
  projectId,
  navigate,
  retry,
}: HomeHeroProps & { retry: () => void }): React.ReactElement {
  const card = useResource(() => load(projectId), [load, projectId]);
  if (card.status === 'loading')
    return (
      <div role="status" aria-label="Reading release readiness" aria-busy="true">
        <Skeleton className="h-64 w-full" />
      </div>
    );
  const empty = card.status === 'error' && isNothingYet(card.message);
  const hero = heroVerdict(card.status === 'ready' ? card.value : null);
  return (
    <Hero
      featured
      headingLevel={2}
      facts={
        card.status === 'ready'
          ? [
              {
                label: 'Passing gates',
                value: String(card.value.reasons.filter((reason) => reason.level === 'go').length),
              },
              {
                label: 'Need review',
                value: String(card.value.reasons.filter((reason) => reason.level !== 'go').length),
              },
            ]
          : undefined
      }
      verdict={hero.verdict}
      word={hero.word}
      reason={
        empty
          ? 'No release data is available yet. Connect a repository and send its first run.'
          : card.status === 'error'
            ? `Lupin could not read the release gates (${card.message.replace(/\.$/u, '')}).`
            : hero.reason
      }
      eyebrow="Release readiness"
    >
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          className="min-h-11"
          onClick={() => navigate(empty ? '/dashboard/setup' : hero.action.to)}
        >
          {empty ? 'Set up Lupin' : hero.action.label}
          <ArrowRight size={16} aria-hidden="true" className="ms-2" />
        </Button>
        {card.status === 'error' && (
          <Button variant="ghost" className="min-h-11" onClick={retry}>
            <RefreshCw size={16} aria-hidden="true" className="me-2" />
            Try again
          </Button>
        )}
      </div>
    </Hero>
  );
}
