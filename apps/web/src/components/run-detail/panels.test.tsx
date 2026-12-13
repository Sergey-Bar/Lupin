import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { makeRun } from '../../test-utils.js';
import { SummaryPanels } from './panels.js';

describe('SummaryPanels', () => {
  it('names the run by its project, not the project id', () => {
    render(
      <SummaryPanels
        run={makeRun({ projectId: 'lupin' })}
        projectName={(id) => (id === 'lupin' ? 'Storefront' : 'Unknown project')}
      />,
    );
    expect(screen.getByTestId('run-project')).toHaveTextContent('Storefront');
  });

  it('never prints the id, even for a project the registry does not hold', () => {
    render(
      <SummaryPanels run={makeRun({ projectId: 'lupin' })} projectName={() => 'Unknown project'} />,
    );
    expect(screen.getByTestId('run-project')).toHaveTextContent('Unknown project');
    expect(screen.getByTestId('run-project')).not.toHaveTextContent('lupin');
  });
});
