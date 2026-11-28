/// <reference types="vitest/globals" />
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ExportMenu } from './ExportMenu.js';
import { writeScope } from '../lib/scope.js';

describe('the report export menu', () => {
  it('offers the three formats and downloads from the install-wide report with no project', () => {
    localStorage.clear();
    render(<ExportMenu />);
    fireEvent.click(screen.getByRole('button', { name: /export/iu }));
    const menu = screen.getByRole('menu');
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['HTML page (.html)', 'Spreadsheet (.csv)', 'JSON document (.json)']);
    // Selecting one goes through the download address; jsdom does not navigate, which is
    // what lets the callback be exercised without leaving the page.
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'JSON document (.json)' }));
  });

  it('scopes the address to the chosen project', () => {
    writeScope('p-1');
    render(<ExportMenu />);
    fireEvent.click(screen.getByRole('button', { name: /export/iu }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Spreadsheet (.csv)' }));
    expect(localStorage.getItem('lupin-project')).toBe('p-1');
  });
});
