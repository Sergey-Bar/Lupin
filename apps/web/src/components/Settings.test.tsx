/// <reference types="vitest/globals" />
import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { SettingsAppearancePage } from './Settings';
import { ThemeProvider } from '../theme/ThemeProvider';
import { PreferencesProvider } from '../theme/preferences';
import { expectNoBlockingAxeViolations } from '../test-axe';
import { expectOnePrimary } from '../test-utils.js';

function renderAppearance() {
  return render(
    <ThemeProvider>
      <PreferencesProvider>
        <SettingsAppearancePage />
      </PreferencesProvider>
    </ThemeProvider>,
  );
}

/** The pressed pill of a named segmented group. */
function pressed(groupLabel: string): string | null {
  const group = screen.getByRole('group', { name: groupLabel });
  const active = within(group)
    .getAllByRole('button')
    .find((button) => button.getAttribute('aria-pressed') === 'true');
  return active?.textContent ?? null;
}

describe('Settings · Appearance', () => {
  it('draws at most one solid primary button on the screen', async () => {
    renderAppearance();
    expect(expectOnePrimary(document.body).length).toBeLessThanOrEqual(1);
  });

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-density');
    document.documentElement.removeAttribute('data-motion');
    document.documentElement.removeAttribute('data-focus');
    document.documentElement.removeAttribute('data-palette');
    document.documentElement.removeAttribute('lang');
    document.documentElement.removeAttribute('dir');
  });

  it('renders a titled Settings page on the no-scroll kit', () => {
    renderAppearance();
    expect(screen.getByTestId('settings-appearance-page')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
  });

  it('puts each control on its title row, so every setting reads the same way', () => {
    renderAppearance();
    for (const name of ['Theme', 'Density', 'Motion']) {
      const heading = screen.getByRole('heading', { name });
      const row = heading.parentElement;
      expect(row, name).not.toBeNull();
      // The segmented control is a sibling of the heading, not a block below the description.
      expect(
        row?.querySelector('[role="radiogroup"], [role="tablist"], [role="group"]'),
        name,
      ).not.toBeNull();
    }
  });

  it('reflects the stored theme and writes the chosen one to localStorage and <html>', () => {
    localStorage.setItem('lupin-theme', 'light');
    renderAppearance();
    expect(pressed('Theme')).toBe('Light');
    fireEvent.click(within(screen.getByRole('group', { name: 'Theme' })).getByText('Dark'));
    expect(localStorage.getItem('lupin-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('carries the setup line while setup is unfinished, so Home does not have to', async () => {
    const onboarding = {
      done: 1,
      total: 4,
      dismissed: false,
      steps: [
        {
          id: 'runner',
          title: 'Check the runner',
          who: 'operator',
          href: '/dashboard/runner',
          state: 'todo',
        },
      ],
    };
    render(
      <ThemeProvider>
        <PreferencesProvider>
          <SettingsAppearancePage
            setup={{
              load: async () => onboarding as never,
              dismiss: async () => onboarding as never,
              role: async () => 'admin',
            }}
          />
        </PreferencesProvider>
      </ThemeProvider>,
    );
    expect(await screen.findByTestId('setup-checklist-progress')).toHaveTextContent('Setup 1 of 4');
    expect(screen.getByRole('link', { name: 'Continue setup' })).toHaveAttribute(
      'href',
      '/dashboard/setup',
    );
  });

  it('asks only how the product looks: no role to pick and no focus mode to manage', () => {
    renderAppearance();
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['Appearance', 'Theme', 'Palette', 'Density', 'Motion', 'Language']);
    expect(screen.queryByRole('group', { name: 'Your role' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Focus mode' })).toBeNull();
  });

  it('names the themes as the page corner does, in the same order: Light, Dark, Auto', () => {
    renderAppearance();
    const picker = screen.getByRole('group', { name: 'Theme' });
    expect(
      Array.from(picker.querySelectorAll('button')).map((button) => button.textContent),
    ).toEqual(['Light', 'Dark', 'Auto']);
  });

  it('sets compact density on <html> when chosen', () => {
    renderAppearance();
    expect(pressed('Density')).toBe('Comfortable');
    fireEvent.click(within(screen.getByRole('group', { name: 'Density' })).getByText('Compact'));
    expect(document.documentElement.dataset['density']).toBe('compact');
  });

  it('chooses a language, persists it and sets the document language and direction', () => {
    renderAppearance();
    const language = screen.getByTestId('language-select');
    expect(language).toHaveValue('en');
    fireEvent.change(language, { target: { value: 'he' } });
    expect(document.documentElement.lang).toBe('he');
    expect(document.documentElement.dir).toBe('rtl');
    expect(JSON.parse(localStorage.getItem('lupin-preferences') ?? '{}')).toMatchObject({
      locale: 'he',
    });
    fireEvent.change(language, { target: { value: 'en' } });
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('reduces motion on <html> when chosen', () => {
    renderAppearance();
    fireEvent.click(within(screen.getByRole('group', { name: 'Motion' })).getByText('Reduced'));
    expect(document.documentElement.dataset['motion']).toBe('reduced');
  });

  it('has no serious or critical axe violations', async () => {
    const { container } = renderAppearance();
    await expectNoBlockingAxeViolations(container);
  });
  it('switches to an OpenCode palette from the Palette setting', () => {
    renderAppearance();
    fireEvent.change(screen.getByRole('combobox', { name: 'Palette' }), {
      target: { value: 'catppuccin' },
    });
    expect(document.documentElement.getAttribute('data-palette')).toBe('catppuccin');
    expect(localStorage.getItem('lupin-palette')).toBe('catppuccin');
  });
});
