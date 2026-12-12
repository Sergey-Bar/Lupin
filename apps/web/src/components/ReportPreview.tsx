import type { ReportPreview as Preview } from '@lupin/shared-contracts';
import { StatusDot } from '@lupin/ui';

type Mark = 'good' | 'warn' | 'bad';

const MARK: Record<Preview['status'], Mark> = { good: 'good', caution: 'warn', bad: 'bad' };
/** The chat platforms' status glyphs, which the product's own mark replaces on screen. */
const GLYPH: Record<string, Mark | 'none'> = {
  '🟢': 'good',
  '🟡': 'warn',
  '🔴': 'bad',
  '•': 'none',
};

function lineOf(raw: string): { mark: Mark | 'none' | undefined; text: string } {
  const [first = '', ...rest] = Array.from(raw);
  const mark = GLYPH[first];
  return mark === undefined ? { mark, text: raw } : { mark, text: rest.join('').trimStart() };
}

/**
 * This period's report as a message card. The text is the plain rendering every chat platform
 * receives; here its status glyphs become the product's mark and its link a link.
 */
export function ReportPreview({ preview }: { preview: Preview }): React.ReactElement {
  const [titleLine = '', ...body] = preview.text.split('\n');
  const link = body.at(-1)?.match(/^https?:\/\/\S+$/u) ? body.pop() : undefined;
  const title = lineOf(titleLine).text;
  return (
    <article data-testid="report-preview" className="grid gap-3 rounded-xl bg-fg/5 p-4">
      <header className="flex items-center justify-between gap-3">
        <h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-fg">
          <StatusDot status={MARK[preview.status]} />
          <span className="truncate">{title}</span>
        </h3>
        <span className="shrink-0 text-xs text-fg-muted">Lupin</span>
      </header>
      <ul className="grid gap-1.5 text-sm text-fg">
        {body.map((raw, index) => {
          const { mark, text } = lineOf(raw);
          return (
            <li key={`${String(index)}:${raw}`} className="flex items-start gap-2">
              {mark === undefined ? null : (
                <span className="flex h-5 w-2 shrink-0 items-center" aria-hidden="true">
                  {mark === 'none' ? (
                    <span className="h-1 w-1 rounded-full bg-fg-muted" />
                  ) : (
                    <StatusDot status={mark} />
                  )}
                </span>
              )}
              <span className={mark === 'none' ? 'text-fg-muted' : undefined}>{text}</span>
            </li>
          );
        })}
      </ul>
      {link === undefined ? null : (
        <a
          href={link}
          className="justify-self-start rounded-sm text-sm font-medium text-accent no-underline hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
        >
          Open in Lupin
        </a>
      )}
    </article>
  );
}
