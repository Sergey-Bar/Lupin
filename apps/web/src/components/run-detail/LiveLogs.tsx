import React from 'react';
import type { RunEvent } from '../../lib/api.js';

/**
 * A running job's output, appended from the SSE stream (MNT-207).
 *
 * The runner redacts each line before it sends it and batches at most 50 lines per event, so
 * this renders what the stream carried and nothing it did not. It shows the last 200 lines:
 * a page that keeps every line of a ten-hour device run is a page that runs out of memory to
 * display the one line that matters. The empty state says *this session* observed no output,
 * because the artifacts remain the record after the job ends.
 */
const MAX_LINES = 200;

interface Line {
  key: string;
  stream: string;
  text: string;
}

export function LiveLogs({ events }: { events: readonly RunEvent[] }): React.ReactElement {
  const lines: Line[] = [];
  for (const event of events) {
    if (event.type !== 'run.log') continue;
    event.payload.lines.forEach((line, index) => {
      lines.push({
        key: `${event.eventId}:${String(index)}`,
        stream: event.payload.stream,
        text: line,
      });
    });
  }
  const shown = lines.slice(-MAX_LINES);
  return (
    <section
      aria-label="Live output"
      data-testid="live-logs"
      className="flex min-h-0 flex-col gap-2 rounded-lg border border-border bg-surface p-3"
    >
      <h2 className="text-sm font-semibold">Live output</h2>
      {shown.length === 0 ? (
        <p className="text-sm text-fg-muted">
          No output has been observed in this browser session. The uploaded logs remain the record
          after the job ends.
        </p>
      ) : (
        <pre
          tabIndex={0}
          role="region"
          aria-label="Output lines"
          className="min-h-0 flex-1 overflow-auto rounded-md bg-surface-sunken p-2 text-xs text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
        >
          <code>
            {shown.map((line) => `${line.stream === 'stderr' ? '! ' : ''}${line.text}`).join('\n')}
          </code>
        </pre>
      )}
      {lines.length > MAX_LINES ? (
        <p className="text-xs text-fg-muted">Showing the last {MAX_LINES} lines.</p>
      ) : null}
    </section>
  );
}
