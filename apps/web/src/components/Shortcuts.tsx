import React from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@lupin/ui';

/**
 * Keyboard shortcuts, and the `?` sheet that lists them.
 *
 * Two-key "go to" chords (`g` then a letter, within a second) because single letters
 * would fire while someone is reading and taps a key. `j` / `k` move through the rows of
 * whatever list the page shows, `Enter` opens the focused one. Nothing fires while focus
 * is in a field, so typing a pairing code or a cron expression never navigates.
 */
export const GO_TO: Readonly<Record<string, { label: string; to: string }>> = {
  n: { label: 'Home', to: '/dashboard/now' },
  r: { label: 'Runs', to: '/dashboard/runs' },
  t: { label: 'Tests', to: '/dashboard/insights' },
  h: { label: 'Health', to: '/dashboard' },
  // Delivery is its own page; `/dashboard/prs` is Pull requests (ledger MNT-184).
  d: { label: 'Delivery', to: '/dashboard/delivery' },
  s: { label: 'Reports', to: '/dashboard/settings/reports' },
  a: { label: 'Access', to: '/dashboard/settings/access' },
  ',': { label: 'Settings', to: '/dashboard/settings' },
};

/** The rows of the page itself — never the navigation around it. */
const ROWS = '[data-page] li, [data-page] tbody tr';
const CHORD_MS = 1_000;

/** Whether a keystroke belongs to a field rather than to the page. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
    target.closest('dialog, [role="dialog"]') !== null
  );
}

function moveRow(step: 1 | -1): void {
  const rows = [...document.querySelectorAll<HTMLElement>(ROWS)];
  if (rows.length === 0) return;
  const current = rows.findIndex(
    (row) => row === document.activeElement || row.contains(document.activeElement),
  );
  const next = rows[Math.min(rows.length - 1, Math.max(0, current + step))] ?? rows[0];
  if (next === undefined) return;
  next.tabIndex = -1;
  next.focus();
  next.scrollIntoView?.({ block: 'nearest' });
}

function ignoresShortcut(event: KeyboardEvent): boolean {
  return event.metaKey || event.ctrlKey || event.altKey || isTypingTarget(event.target);
}

function clickPrimary(event: KeyboardEvent): boolean {
  const primary = document.querySelector<HTMLElement>('[data-primary="true"]');
  if (primary === null) return false;
  event.preventDefault();
  primary.click();
  return true;
}

function openFocusedRow(): void {
  const active = document.activeElement;
  if (active?.matches(ROWS) !== true) return;
  active.querySelector<HTMLElement>('a, button')?.click();
}

function handleAction(
  event: KeyboardEvent,
  key: string,
  setOpen: (open: boolean) => void,
): boolean {
  if (key === '?') {
    event.preventDefault();
    setOpen(true);
    return true;
  }
  if (key === 'a') return clickPrimary(event);
  if (key === 'j') {
    moveRow(1);
    return true;
  }
  if (key === 'k') {
    moveRow(-1);
    return true;
  }
  return false;
}

export function Shortcuts(): React.ReactElement {
  const navigate = useNavigate();
  const [open, setOpen] = React.useState(false);
  const chord = React.useRef<number | null>(null);
  React.useEffect(() => {
    /** The second key of a `g` chord: go there if it names a place. Returns true if consumed. */
    const finishChord = (event: KeyboardEvent, key: string): boolean => {
      if (chord.current === null || Date.now() - chord.current >= CHORD_MS) return false;
      chord.current = null;
      const target = GO_TO[key];
      if (target !== undefined) {
        event.preventDefault();
        void navigate({ to: target.to });
      }
      return true;
    };
    const onKey = (event: KeyboardEvent) => {
      if (ignoresShortcut(event)) return;
      const key = event.key.toLowerCase();
      if (finishChord(event, key)) return;
      if (key === 'g') {
        chord.current = Date.now();
        return;
      }
      if (handleAction(event, key, setOpen)) return;
      if (event.key === 'Enter') openFocusedRow();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent data-testid="shortcuts-help">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          {Object.entries(GO_TO).map(([key, target]) => (
            <React.Fragment key={key}>
              <dt className="tabular-nums">g {key}</dt>
              <dd>Go to {target.label}</dd>
            </React.Fragment>
          ))}
          <dt className="tabular-nums">a</dt>
          <dd>Take the page’s main action</dd>
          <dt className="tabular-nums">e</dt>
          <dd>Explain this run (on a run)</dd>
          <dt className="tabular-nums">j / k</dt>
          <dd>Next / previous row</dd>
          <dt className="tabular-nums">Enter</dt>
          <dd>Open the focused row</dd>
          <dt className="tabular-nums">Ctrl K</dt>
          <dd>Command palette</dd>
          <dt className="tabular-nums">?</dt>
          <dd>This list</dd>
        </dl>
      </DialogContent>
    </Dialog>
  );
}
