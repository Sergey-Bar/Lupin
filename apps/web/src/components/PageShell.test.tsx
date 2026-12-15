import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PageShell } from './PageShell.js';

describe('PageShell', () => {
  it('keeps the screen name and the body in every state, including before the data arrives', () => {
    render(
      <PageShell title="Test health" testId="tests-health-page">
        <p>Loading</p>
      </PageShell>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Test health' })).toBeInTheDocument();
    expect(screen.getByTestId('tests-health-page')).toHaveTextContent('Loading');
  });
});
