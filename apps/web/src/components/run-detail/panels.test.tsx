import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { makeRun } from '../../test-utils.js';
import { SummaryPanels } from './panels.js';

describe('SummaryPanels', () => {
  it('names the run by its project, not the project id', async () => {
    render(
      <SummaryPanels
        run={makeRun({ projectId: 'lupin' })}
        listProjects={() => Promise.resolve([{ id: 'lupin', name: 'Storefront' }])}
      />,
    );
    await waitFor(() => expect(screen.getByTestId('run-project')).toHaveTextContent('Storefront'));
  });

  it('keeps the id when the projects cannot be read', async () => {
    render(
      <SummaryPanels
        run={makeRun({ projectId: 'lupin' })}
        listProjects={() => Promise.reject(new Error('offline'))}
      />,
    );
    await waitFor(() => expect(screen.getByTestId('run-project')).toHaveTextContent('lupin'));
  });
});
