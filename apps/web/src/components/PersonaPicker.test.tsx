import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PersonaPicker } from './PersonaPicker.js';
import { PREFERENCES_KEY, PreferencesProvider } from '../theme/preferences.js';

/**
 * The selector stores the choice and puts it in the address. The route test covers the
 * address arriving; this covers the two ways a person leaves it.
 */
describe('the persona selector', () => {
  it('stores a chosen persona and opens its address', async () => {
    localStorage.clear();
    const navigate = vi.fn();
    render(
      <PreferencesProvider>
        <PersonaPicker navigate={navigate} />
      </PreferencesProvider>,
    );
    await userEvent.selectOptions(screen.getByLabelText('Persona'), 'qa-lead');
    expect(navigate).toHaveBeenCalledWith('/dashboard/for/qa-lead');
    expect(JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? '{}').persona).toBe('qa-lead');
  });

  it('clears the persona and returns to the default Home', async () => {
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ persona: 'developer' }));
    const navigate = vi.fn();
    render(
      <PreferencesProvider>
        <PersonaPicker navigate={navigate} />
      </PreferencesProvider>,
    );
    await userEvent.selectOptions(screen.getByLabelText('Persona'), '');
    expect(navigate).toHaveBeenCalledWith('/dashboard/now');
    expect(JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? '{}').persona).toBeNull();
  });
});
