import React from 'react';
import { MenuButton } from '@lupin/ui';
import { resolveScope, SCOPE_EVENT } from '../lib/scope.js';

/**
 * Download the Quality & Health report in one of its three formats.
 *
 * The three addresses are the same model on the server (one route per format), and every one
 * is `?download=1` so the browser saves a file rather than navigating to it. The chosen
 * project scopes the report; with none chosen, the install-wide one is exported.
 */
const FORMATS = [
  { value: 'html', label: 'HTML page (.html)' },
  { value: 'csv', label: 'Spreadsheet (.csv)' },
  { value: 'json', label: 'JSON document (.json)' },
] as const;

export function ExportMenu(): React.ReactElement {
  // The chosen project, read without requiring a router. The menu is drawn in tests that
  // render the page alone, and a control that only works under a router would be a page that
  // crashes without one.
  const [, bump] = React.useReducer((count: number) => count + 1, 0);
  React.useEffect(() => {
    window.addEventListener(SCOPE_EVENT, bump);
    return () => window.removeEventListener(SCOPE_EVENT, bump);
  }, []);
  const fromAddress = new URLSearchParams(window.location.search).get('project') ?? undefined;
  const projectId = resolveScope(fromAddress);
  // The install-wide report has its own address: `/api/v1/report.html` is the notification
  // digest's, and a second registration there would be shadowed.
  const base =
    projectId === undefined
      ? '/api/v1/quality-report'
      : `/api/v1/projects/${encodeURIComponent(projectId)}/report`;
  return (
    <MenuButton
      label="Export the Quality & Health report"
      items={FORMATS.map((format) => ({ value: format.value, label: format.label }))}
      onSelect={(format) => {
        window.location.assign(`${base}.${format}?download=1`);
      }}
      data-testid="export-menu"
    >
      Export
    </MenuButton>
  );
}
