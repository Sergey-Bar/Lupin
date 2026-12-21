import {
  forwardRef,
  useEffect,
  useId,
  useState,
  useRef,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Search, X, ArrowUpRight } from 'lucide-react';
import { cn } from '../../lib/utils.js';

export interface CommandAction {
  id: string;
  kind?: 'navigation' | 'action' | 'ask';
  label: string;
  onSelect: () => void;
  /** Other words a person might type for this action, so a question finds it. */
  keywords?: readonly string[];
}

/** Words that carry no meaning in a question, so they match nothing. */
const STOP = new Set([
  'the',
  'is',
  'are',
  'was',
  'we',
  'it',
  'a',
  'an',
  'to',
  'of',
  'do',
  'did',
  'can',
  'what',
  'which',
  'why',
  'how',
  'my',
  'our',
  'any',
  'show',
  'me',
]);

/**
 * The actions a query finds, best first. A label that contains the query as typed wins
 * outright (so "go to runs" works as it always did); otherwise each meaningful word of the
 * query that appears in the label or the keywords scores one, and nothing scoring zero shows.
 */
export function matchActions(actions: readonly CommandAction[], query: string): CommandAction[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [...actions];
  const words = needle.split(/\s+/u).filter((word) => word.length > 1 && !STOP.has(word));
  return actions
    .map((action, index) => {
      const label = action.label.toLowerCase();
      const hay = [label, ...(action.keywords ?? []).map((word) => word.toLowerCase())].join(' ');
      const score = label.includes(needle)
        ? 1000
        : words.filter((word) => hay.includes(word)).length;
      return { action, score, index };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.action);
}

function paletteActions(
  actions: CommandAction[],
  query: string,
  recentIds: string[],
  onAsk?: (question: string) => void,
): CommandAction[] {
  const asked = query.trim();
  const askAction: CommandAction[] =
    onAsk === undefined || asked === ''
      ? []
      : [
          {
            id: 'ask-copilot',
            kind: 'ask',
            label: `Ask Lupin: “${asked}”`,
            onSelect: () => onAsk(asked),
          },
        ];
  return query
    ? [...matchActions(actions, query), ...askAction]
    : [
        ...recentIds.flatMap((id) => actions.filter((action) => action.id === id)),
        ...actions.filter((action) => !recentIds.includes(action.id)),
      ];
}

function actionHint(action: CommandAction | undefined): string {
  if (!action) return 'No matching commands. Try a page name or another phrase.';
  const verb =
    action.kind === 'navigation' ? 'open page' : action.kind === 'ask' ? 'ask AI' : 'run action';
  return `Enter: ${verb} · ${action.label}`;
}

function dockClassOf(persistent: boolean): string {
  return persistent
    ? 'relative z-dropdown mx-4 mb-3 h-16 shrink-0 sm:mx-6'
    : 'fixed inset-0 z-modal bg-black/30 flex items-start justify-center p-4 pt-[max(4rem,12dvh)] animate-fade-in';
}

function paletteClassOf(persistent: boolean, className: string | undefined): string {
  return cn(
    'relative flex max-h-[80dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border-default animate-zoom-in-95',
    'surface-translucent shadow-elevation-3',
    persistent && 'absolute bottom-0 left-1/2 -translate-x-1/2 flex-col-reverse',
    className,
  );
}

function inputPlaceholder(persistent: boolean): string {
  return persistent ? 'Ask Lupin or search anything…' : 'Type a command or search...';
}

function panelRole(persistent: boolean): 'search' | 'dialog' {
  return persistent ? 'search' : 'dialog';
}

function ariaModalOf(persistent: boolean): true | undefined {
  return persistent ? undefined : true;
}

function activeOptionId(
  listboxId: string,
  count: number,
  selectedIndex: number,
): string | undefined {
  return count > 0 ? `${listboxId}-option-${selectedIndex}` : undefined;
}

function openValue<T>(isOpen: boolean, value: T): T | undefined {
  return isOpen ? value : undefined;
}

interface CommandListProps {
  open: boolean;
  listboxId: string;
  actions: CommandAction[];
  selectedIndex: number;
  onSelect: (action: CommandAction) => void;
  onHover: (index: number) => void;
}

function CommandList({
  open,
  listboxId,
  actions,
  selectedIndex,
  onSelect,
  onHover,
}: CommandListProps) {
  if (!open) return null;
  return (
    <div
      id={listboxId}
      role="listbox"
      aria-label="Commands"
      className="min-h-0 max-h-[300px] overflow-y-auto p-2 animate-fade-in"
    >
      {actions.length === 0 ? (
        <div className="py-6 text-center text-sm text-text-primary">No results found.</div>
      ) : (
        <div className="flex flex-col gap-1">
          {actions.map((action, index) => {
            const isSelected = index === selectedIndex;
            return (
              <div
                key={action.id}
                id={`${listboxId}-option-${index}`}
                role="option"
                aria-label={action.label}
                aria-selected={isSelected}
                // Not a tab stop: in a combobox the DOM focus belongs to the
                // input and the active option is conveyed by
                // `aria-activedescendant`, so a second tab stop here would
                // put the user out of step with what is announced.
                tabIndex={-1}
                onMouseEnter={() => onHover(index)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSelect(action);
                }}
                className={cn(
                  'flex w-full cursor-pointer items-center rounded-md px-3 py-2 text-sm text-start transition-colors',
                  isSelected
                    ? 'bg-brand-50 text-brand-700 font-medium'
                    : // `text-primary`, not `text-secondary`: the palette is glass over a
                      // dimmed page, and the secondary ink measured 3.77:1 on that
                      // composite in the light theme.
                      'text-text-primary hover:bg-bg-muted',
                )}
              >
                <span className="inline-flex items-center gap-3">
                  <ArrowUpRight size={16} aria-hidden="true" />
                  {action.label}
                </span>
                <span aria-hidden="true" className="ms-auto ps-3 text-xs text-text-muted">
                  {action.kind === 'navigation' ? 'Page' : action.kind === 'ask' ? 'AI' : 'Action'}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export interface CommandPaletteProps extends HTMLAttributes<HTMLDivElement> {
  actions: CommandAction[];
  persistent?: boolean;
  open?: boolean; // Can be controlled externally
  onOpenChange?: (open: boolean) => void;
  /** Offered last whenever something is typed: hands the words to the copilot. */
  onAsk?: (question: string) => void;
}

const RECENT_KEY = 'lupin-cmd-recent';
const MAX_RECENT = 8;

export const CommandPalette = forwardRef<HTMLDivElement, CommandPaletteProps>(
  (
    { actions, persistent = false, open: controlledOpen, onOpenChange, onAsk, className, ...props },
    ref,
  ) => {
    const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
    const isOpen = controlledOpen !== undefined ? controlledOpen : uncontrolledOpen;
    const [query, setQuery] = useState('');
    const [selectedIndex, setSelectedIndex] = useState(0);
    const [recentIds, setRecentIds] = useState<string[]>([]);
    const inputRef = useRef<HTMLInputElement>(null);
    const dockRef = useRef<HTMLDivElement>(null);
    const closeRef = useRef<HTMLButtonElement>(null);
    const listboxId = useId();
    /**
     * Focus has to come back wherever the user was when they hit Ctrl+K.
     * `setIsOpen(false)` unmounts the panel in the same commit, so by the time a
     * plain `focus()` ran there would be nothing to focus and the user would be
     * dropped at the top of the document.
     */
    const returnFocusTo = useRef<HTMLElement | null>(null);

    const setIsOpen = (v: boolean) => {
      if (v) {
        returnFocusTo.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
      }
      if (onOpenChange) onOpenChange(v);
      if (controlledOpen === undefined) setUncontrolledOpen(v);
      if (!v) {
        const target = returnFocusTo.current;
        returnFocusTo.current = null;
        if (target && document.contains(target) && (!persistent || target !== inputRef.current))
          target.focus();
      }
    };

    useEffect(() => {
      try {
        const stored = localStorage.getItem(RECENT_KEY);
        if (stored) {
          setRecentIds(JSON.parse(stored));
        }
      } catch (_e) {
        // Ignore
      }
    }, []);

    useEffect(() => {
      const handleKeyDown = (e: KeyboardEvent) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
          e.preventDefault();
          setIsOpen(!isOpen);
        }
        if (e.key === 'Escape' && isOpen) {
          e.preventDefault();
          setIsOpen(false);
        }
      };
      document.addEventListener('keydown', handleKeyDown);
      return () => document.removeEventListener('keydown', handleKeyDown);
    }, [isOpen]);

    useEffect(() => {
      if (isOpen) {
        if (!persistent) setQuery('');
        setSelectedIndex(0);
        setTimeout(() => inputRef.current?.focus(), 0);
      }
    }, [isOpen]);

    const filteredActions = paletteActions(actions, query, recentIds, onAsk);

    const handleSelect = (action: CommandAction) => {
      action.onSelect();

      const newRecent = [action.id, ...recentIds.filter((id) => id !== action.id)].slice(
        0,
        MAX_RECENT,
      );
      setRecentIds(newRecent);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(newRecent));
      } catch (_e) {
        // Ignore
      }

      setIsOpen(false);
    };

    const handleKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((i) => Math.min(i + 1, filteredActions.length - 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((i) => Math.max(i - 1, 0));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const action = filteredActions[selectedIndex];
        if (action) {
          handleSelect(action);
        }
      } else if (e.key === 'Tab' && !persistent) {
        e.preventDefault();
        closeRef.current?.focus();
      }
    };

    useEffect(() => {
      if (!persistent || !isOpen) return;
      const dismiss = (event: PointerEvent) => {
        if (event.target instanceof Node && !dockRef.current?.contains(event.target))
          setIsOpen(false);
      };
      document.addEventListener('pointerdown', dismiss);
      return () => document.removeEventListener('pointerdown', dismiss);
    }, [persistent, isOpen]);

    if (!isOpen && !persistent) return null;

    const activeId = activeOptionId(listboxId, filteredActions.length, selectedIndex);

    return (
      <div ref={dockRef} className={dockClassOf(persistent)}>
        {!persistent && (
          <button
            type="button"
            tabIndex={-1}
            aria-label="Dismiss search"
            onClick={() => setIsOpen(false)}
            className="absolute inset-0 cursor-default"
          />
        )}
        <div
          ref={ref}
          role={panelRole(persistent)}
          aria-modal={ariaModalOf(persistent)}
          aria-label="Command palette"
          className={paletteClassOf(persistent, className)}
          {...props}
        >
          <div className="flex shrink-0 items-center border-b border-border-default px-3">
            <Search className="h-5 w-5 text-text-muted shrink-0" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              /*
               * The combobox pattern. Without `role="combobox"` the input is just
               * a text field: nothing tells a screen-reader user that a list of
               * options exists below it, that it is filtered as they type, or
               * which option Enter will run — even though all three are true.
               * `aria-activedescendant` is what makes the arrow keys audible,
               * because focus never leaves the input.
               */
              role="combobox"
              aria-label="Search or ask Lupin"
              onFocus={() => {
                if (persistent && !isOpen) setIsOpen(true);
              }}
              aria-expanded={isOpen}
              aria-controls={openValue(isOpen, listboxId)}
              aria-autocomplete="list"
              aria-activedescendant={openValue(isOpen, activeId)}
              className="flex h-16 w-full bg-transparent py-3 ps-3 pe-2 text-sm placeholder:text-text-muted text-text-primary focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-border-focus"
              placeholder={inputPlaceholder(persistent)}
              value={query}
              onClick={() => {
                if (persistent && !isOpen) setIsOpen(true);
              }}
              onChange={(e) => {
                if (persistent && !isOpen) setIsOpen(true);
                setQuery(e.target.value);
                setSelectedIndex(0);
              }}
              onKeyDown={handleKeyDown}
            />
            {isOpen && (
              <button
                type="button"
                ref={closeRef}
                aria-label="Close search"
                onKeyDown={(event) => {
                  if (event.key === 'Tab' && !persistent) {
                    event.preventDefault();
                    inputRef.current?.focus();
                  }
                }}
                onClick={() => setIsOpen(false)}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-fg-muted hover:bg-fg/8 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-border-focus"
              >
                <X size={18} aria-hidden="true" />
              </button>
            )}
          </div>
          {isOpen && (
            <div
              className="flex items-center gap-2 border-t border-border px-4 py-2 text-xs text-text-muted"
              aria-live="polite"
            >
              {actionHint(filteredActions[selectedIndex])}
            </div>
          )}
          <CommandList
            open={isOpen}
            listboxId={listboxId}
            actions={filteredActions}
            selectedIndex={selectedIndex}
            onSelect={handleSelect}
            onHover={setSelectedIndex}
          />
        </div>
      </div>
    );
  },
);

CommandPalette.displayName = 'CommandPalette';
