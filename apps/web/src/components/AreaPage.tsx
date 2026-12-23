import React from 'react';
import { ArrowRight, RefreshCw, Badge, Button, Hero, StatusDot, cn } from '@lupin/ui';
import { PageBody, PageFrame } from './kit.js';
import { AreaHeader, AreaNotices, AreaVerdict } from './AreaPageParts.js';
import { useCommandActions } from '../hooks/useCommandActions.js';

type HeroProps = React.ComponentProps<typeof Hero>;

/**
 * One area of the pyramid (Tests, Health, Delivery), drawn the same way every time so a reader
 * learns the shape once: a one-sentence verdict, at most three things to act on, the rest
 * folded, and the raw numbers under "Details" for the reader who wants them.
 *
 * The rules are the ADHD-friendly ones, and `AreaPage.test.tsx` holds each: one primary button
 * on the screen, at most three items above the fold, a word beside every dot, and a marker on
 * what is new since the last visit. Motion is the calm arrival only, staggered by token.
 */
export type AreaTone = 'bad' | 'warn' | 'good' | 'info';

export type AreaAction =
  | { label: string; to: string }
  /** Lupin does it for you: the label is the verb, and the button shows progress. */
  | { label: string; run: () => Promise<void | { to: string }>; busyLabel?: string };

export interface AreaItem {
  id: string;
  title: string;
  detail: string;
  tone: AreaTone;
  /** When it happened, for the "new since your last visit" marker. */
  at?: string;
  action: AreaAction;
  evidence?: { label: string; to: string };
}

export const ABOVE_THE_FOLD = 3;

const TONE_WORD: Record<AreaTone, string> = {
  bad: 'Needs you',
  warn: 'Worth a look',
  good: 'Fine',
  info: 'For context',
};

const STAGGER = [
  '',
  '[animation-delay:var(--lupin-duration-75)]',
  '[animation-delay:var(--lupin-duration-150)]',
];

function busyWord(action: { label: string; busyLabel?: string }): string {
  if (action.busyLabel !== undefined) return action.busyLabel;
  const verb = action.label.split(' ')[0] ?? action.label;
  return verb.endsWith('e') ? `${verb.slice(0, -1)}ing` : `${verb}ing`;
}

/** Whether an item arrived since the reader last opened this area. */
function isFresh(entry: AreaItem, lastVisit: string | null): boolean {
  return lastVisit !== null && entry.at !== undefined && entry.at > lastVisit;
}

/** The dense view: open under a heading, or folded behind "Details". */
function AreaDetails({
  details,
  open,
  title,
}: {
  details: React.ReactNode;
  open: boolean;
  title: string;
}): React.ReactElement | null {
  if (details === undefined) return null;
  if (open) {
    return (
      <section aria-labelledby="area-details-title" className="flex flex-col gap-3">
        <h2 id="area-details-title" className="text-lg font-semibold tracking-tight text-fg">
          {title}
        </h2>
        {details}
      </section>
    );
  }
  return (
    <details data-testid="area-details" data-chrome="secondary" className="group">
      <summary className="cursor-pointer select-none rounded-md py-2 text-sm text-fg-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus">
        {title}
      </summary>
      <div className="mt-4 flex flex-col gap-4">{details}</div>
    </details>
  );
}

export function AreaPage({
  title,
  verdict,
  items,
  navigate,
  details,
  detailsOpen = false,
  detailsTitle = 'Details',
  clear = 'Nothing here needs you.',
  actions,
  subtitle,
  hero,
  highlights,
}: {
  title: string;
  verdict: string;
  items: readonly AreaItem[];
  navigate: (to: string) => void;
  /** The dense, senior view: every number and panel, folded until asked for. */
  details?: React.ReactNode;
  /**
   * Draw `details` open under a heading instead of folded. For a page whose details are the
   * page itself (Runs: the run table), so the list is never hidden behind a click.
   */
  detailsOpen?: boolean;
  detailsTitle?: string;
  clear?: string;
  /** The page's switchers (project, window), drawn in the header. */
  actions?: React.ReactNode;
  /** Which subject this is about (the project), so the reader knows where they are. */
  subtitle?: React.ReactNode;
  /** The page's one verdict, full width above everything (kit v2 `Hero`). */
  hero?: React.ReactNode;
  /** The key figures with their charts, between the verdict and the list. */
  highlights?: React.ReactNode;
}): React.ReactElement {
  const key = `lupin-area-${title.toLowerCase()}`;
  const [lastVisit] = React.useState<string | null>(() => localStorage.getItem(key));
  React.useEffect(() => {
    localStorage.setItem(key, new Date().toISOString());
  }, [key]);
  const [doneIds, setDone] = React.useState<readonly string[]>([]);
  const live = items.filter((entry) => !doneIds.includes(entry.id));
  // With a status band, the first thing to do is said in the band with the page's one primary
  // button, and the list below starts at the second: one focal point, nothing said twice.
  const bandHero = React.isValidElement<HeroProps>(hero) && hero.type === Hero ? hero : null;
  const lead = bandHero === null ? undefined : live[0];
  const listed = lead === undefined ? live : live.slice(1);
  const top = listed.slice(0, ABOVE_THE_FOLD);
  const rest = listed.slice(ABOVE_THE_FOLD);
  // "For context" and "Fine" items are information, not work, so they are not counted.
  const needing = live.filter((entry) => entry.tone === 'bad' || entry.tone === 'warn').length;
  const [actionFailure, setActionFailure] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const finish = (entry: AreaItem) => setDone((ids) => [...ids, entry.id]);
  const announce = (entry: AreaItem) => setNotice(`Done: ${entry.title}`);
  // Every action Lupin can take here is in the command palette too, so "quarantine login"
  // or "retry" does it from anywhere on the page. It runs exactly as the button does.
  const paletteActions = React.useMemo(
    () =>
      live.flatMap((entry) => {
        const { action } = entry;
        return 'run' in action
          ? [
              {
                id: `area-act-${entry.id}`,
                label: `${action.label}: ${entry.title}`,
                keywords: [title],
                onSelect: () => {
                  setActionFailure(null);
                  void action
                    .run()
                    .then((result) => {
                      if (result) navigate(result.to);
                      finish(entry);
                      announce(entry);
                    })
                    .catch((error: unknown) =>
                      setActionFailure(
                        error instanceof Error ? error.message : 'The action failed. Try again.',
                      ),
                    );
                },
              },
            ]
          : [];
      }),
    // `live` is derived from `items` and the finished ids each render.
    [items, doneIds, title],
  );
  useCommandActions(paletteActions);
  return (
    <PageFrame data-testid={`area-${title.toLowerCase()}`}>
      <AreaHeader title={title} actions={actions} subtitle={subtitle} />
      <PageBody>
        <AreaBand
          hero={hero}
          bandHero={bandHero}
          lead={lead}
          navigate={navigate}
          finish={finish}
          announce={announce}
        />
        {highlights}
        {/* With a hero the verdict is already said, at display size; once is enough. */}
        <AreaVerdict hero={hero} verdict={verdict} first={top[0]} needing={needing} />
        <AreaNotices actionFailure={actionFailure} notice={notice} />
        <AreaTop
          title={title}
          top={top}
          lead={lead}
          hero={hero}
          clear={clear}
          lastVisit={lastVisit}
          navigate={navigate}
          finish={finish}
          announce={announce}
        />
        <AreaRest
          rest={rest}
          lastVisit={lastVisit}
          navigate={navigate}
          finish={finish}
          announce={announce}
        />
        <AreaDetails details={details} open={detailsOpen} title={detailsTitle} />
      </PageBody>
    </PageFrame>
  );
}

function AreaTop({
  title,
  top,
  lead,
  hero,
  clear,
  lastVisit,
  navigate,
  finish,
  announce,
}: {
  title: string;
  top: readonly AreaItem[];
  lead: AreaItem | undefined;
  hero: React.ReactNode;
  clear: string;
  lastVisit: string | null;
  navigate: (to: string) => void;
  finish: (entry: AreaItem) => void;
  announce: (entry: AreaItem) => void;
}): React.ReactElement | null {
  if (top.length === 0) {
    if (hero !== undefined) return null;
    return (
      <p data-testid="area-clear" className="rounded-lg bg-surface p-6 text-sm text-fg-muted">
        {clear}
      </p>
    );
  }
  return (
    <ol aria-label={`${title}: what to do`} className="flex flex-col gap-2">
      {top.map((entry, index) => (
        <Row
          key={entry.id}
          entry={entry}
          primary={index === 0 && lead === undefined}
          fresh={isFresh(entry, lastVisit)}
          className={STAGGER[index] ?? ''}
          navigate={navigate}
          onDone={() => finish(entry)}
          onSucceeded={() => announce(entry)}
        />
      ))}
    </ol>
  );
}

function AreaRest({
  rest,
  lastVisit,
  navigate,
  finish,
  announce,
}: {
  rest: readonly AreaItem[];
  lastVisit: string | null;
  navigate: (to: string) => void;
  finish: (entry: AreaItem) => void;
  announce: (entry: AreaItem) => void;
}): React.ReactElement | null {
  if (rest.length === 0) return null;
  return (
    <details data-testid="area-rest" data-chrome="secondary" className="text-sm text-fg-muted">
      <summary className="cursor-pointer select-none rounded-md py-1 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus">
        {String(rest.length)} more when you are ready
      </summary>
      <ol className="mt-2 flex flex-col gap-2">
        {rest.map((entry) => (
          <Row
            key={entry.id}
            entry={entry}
            primary={false}
            fresh={isFresh(entry, lastVisit)}
            className=""
            navigate={navigate}
            folded
            onDone={() => finish(entry)}
            onSucceeded={() => announce(entry)}
          />
        ))}
      </ol>
    </details>
  );
}

/**
 * What a row's button does: navigate, or run the action and leave with the exit motion. A
 * failed action stays on screen with its error, so nothing is silently dropped.
 */
function useRowAction(
  entry: AreaItem,
  navigate: (to: string) => void,
  onDone: () => void,
  onSucceeded: () => void,
) {
  const [state, setState] = React.useState<{ busy: boolean; error: string | null }>({
    busy: false,
    error: null,
  });
  const [leaving, setLeaving] = React.useState(false);
  // A fallback for a browser that never fires `animationend`: the exit is 75ms by token, so
  // 200ms is always past it.
  React.useEffect(() => {
    if (!leaving) return undefined;
    const timer = window.setTimeout(onDone, 200);
    return () => window.clearTimeout(timer);
  }, [leaving, onDone]);
  const { action } = entry;
  const act = async () => {
    if ('to' in action) {
      navigate(action.to);
      return;
    }
    setState({ busy: true, error: null });
    try {
      const result = await action.run();
      if (result) navigate(result.to);
      onSucceeded();
      // Leave with the exit motion; with motion reduced there is no animation to wait for.
      if (prefersReducedMotion()) onDone();
      else setLeaving(true);
    } catch (error) {
      setState({ busy: false, error: error instanceof Error ? error.message : String(error) });
    }
  };
  return { state, leaving, act };
}

/** The page's band: led by the first thing to do when there is one, else as the page drew it. */
function AreaBand({
  hero,
  bandHero,
  lead,
  navigate,
  finish,
  announce,
}: {
  hero: React.ReactNode;
  bandHero: React.ReactElement<HeroProps> | null;
  lead: AreaItem | undefined;
  navigate: (to: string) => void;
  finish: (entry: AreaItem) => void;
  announce: (entry: AreaItem) => void;
}): React.ReactNode {
  if (bandHero === null || lead === undefined) return hero;
  return (
    <BandLead
      key={lead.id}
      hero={bandHero}
      entry={lead}
      navigate={navigate}
      onDone={() => finish(lead)}
      onSucceeded={() => announce(lead)}
    />
  );
}

/**
 * The band, leading with the first thing to do: its title as the reason, its detail under it,
 * and its action as the page's one primary button at the end of the band.
 */
function BandLead({
  hero,
  entry,
  navigate,
  onDone,
  onSucceeded,
}: {
  hero: React.ReactElement<HeroProps>;
  entry: AreaItem;
  navigate: (to: string) => void;
  onDone: () => void;
  onSucceeded: () => void;
}): React.ReactElement {
  const { state, act } = useRowAction(entry, navigate, onDone, onSucceeded);
  const reason = (
    <>
      <span className="block text-base font-medium text-fg">{entry.title}</span>
      <span className="block text-fg-muted">
        {entry.detail}
        {hero.props.reason === undefined || hero.props.reason === '' ? null : (
          <> · {hero.props.reason}</>
        )}
      </span>
      {state.error === null ? null : (
        <span role="alert" className="mt-1 block text-danger">
          {state.error}
        </span>
      )}
    </>
  );
  return React.cloneElement(hero, {
    reason,
    children: (
      <div className="flex flex-wrap items-center gap-2">
        {entry.evidence && (
          <Button variant="secondary" onClick={() => navigate(entry.evidence!.to)}>
            {entry.evidence.label}
          </Button>
        )}
        <RowButton primary busy={state.busy} action={entry.action} onClick={() => void act()} />
      </div>
    ),
  });
}

function Row({
  entry,
  primary,
  fresh,
  className,
  navigate,
  onDone,
  onSucceeded,
  folded = false,
}: {
  entry: AreaItem;
  primary: boolean;
  fresh: boolean;
  className: string;
  navigate: (to: string) => void;
  onDone: () => void;
  onSucceeded: () => void;
  folded?: boolean;
}): React.ReactElement {
  const { state, leaving, act } = useRowAction(entry, navigate, onDone, onSucceeded);
  const { action } = entry;
  return (
    <li
      data-testid={`area-${folded ? 'folded' : 'item'}-${entry.id}`}
      data-leaving={leaving ? 'true' : undefined}
      onAnimationEnd={leaving ? onDone : undefined}
      className={cn(
        leaving ? 'animate-fade-out' : 'animate-fade-in',
        'flex flex-col gap-3 rounded-2xl surface-pane p-5 sm:p-6 sm:flex-row sm:items-center sm:justify-between',
        primary && 'p-6',
        className,
      )}
    >
      <div className="min-w-0">
        {/* The dot and the title share a line; the tone word is for a screen reader, so the
            severity is never colour alone and no label sits above the title. */}
        <p
          className={cn(
            'flex items-center gap-2 font-medium text-fg',
            primary ? 'text-xl' : 'text-sm',
          )}
        >
          <StatusDot status={entry.tone === 'warn' ? 'warn' : entry.tone} />
          <span className="sr-only">{TONE_WORD[entry.tone]}: </span>
          <span className="line-clamp-2 min-w-0">{entry.title}</span>
          {fresh ? <Badge variant="outline">new</Badge> : null}
        </p>
        <p className="truncate text-sm text-fg-muted">{entry.detail}</p>
        {state.error === null ? null : (
          <p role="alert" className="mt-1 text-sm text-danger">
            {state.error}
          </p>
        )}
      </div>
      <RowButton primary={primary} busy={state.busy} action={action} onClick={() => void act()} />
    </li>
  );
}

function rowButtonLabel(busy: boolean, action: AreaItem['action']): string {
  return busy && !('to' in action) ? busyWord(action) : action.label;
}

function RowButtonContent({
  busy,
  action,
  label,
  size,
}: {
  busy: boolean;
  action: AreaItem['action'];
  label: string;
  size: number;
}): React.ReactElement {
  return (
    <>
      {busy ? <RefreshCw size={size} aria-hidden="true" className="me-2" /> : null}
      {label}
      {!busy && 'to' in action ? (
        <ArrowRight size={size} aria-hidden="true" className="ms-2" />
      ) : null}
    </>
  );
}

/** The row's one action; the first row's is the page's primary, with the `a` shortcut. */
function RowButton({
  primary,
  busy,
  action,
  onClick,
}: {
  primary: boolean;
  busy: boolean;
  action: AreaItem['action'];
  onClick: () => void;
}): React.ReactElement {
  const label = rowButtonLabel(busy, action);
  if (!primary) {
    return (
      <Button
        data-primary="false"
        variant="outline"
        size="sm"
        className="shrink-0"
        disabled={busy}
        aria-busy={busy}
        onClick={onClick}
      >
        <RowButtonContent busy={busy} action={action} label={label} size={14} />
      </Button>
    );
  }
  return (
    <Button
      data-primary="true"
      aria-keyshortcuts="a"
      title={`${label} (A)`}
      variant="primary"
      size="md"
      className="shrink-0"
      disabled={busy}
      aria-busy={busy}
      onClick={onClick}
    >
      <RowButtonContent busy={busy} action={action} label={label} size={16} />
    </Button>
  );
}

/** The reader's motion choice: the OS setting, or Lupin's own Motion setting (`data-motion`). */
function prefersReducedMotion(): boolean {
  if (document.documentElement.dataset['motion'] === 'reduced') return true;
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
