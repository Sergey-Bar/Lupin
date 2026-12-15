import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Kpi, PageBody, PageHeader, PageShell, ScrollRegion, Segmented } from './kit.js';

describe('ScrollRegion', () => {
  it('is a labelled region a keyboard can reach', () => {
    render(<ScrollRegion label="Artifact list">rows</ScrollRegion>);
    const region = screen.getByRole('region', { name: 'Artifact list' });
    // `tabIndex=0` is what lets a keyboard scroll it (axe `scrollable-region-focusable`).
    expect(region).toHaveAttribute('tabindex', '0');
  });

  it('scrolls only from lg, where the panels sit side by side', () => {
    render(<ScrollRegion label="Rows">rows</ScrollRegion>);
    const classes = screen.getByRole('region', { name: 'Rows' }).className.split(/\s+/u);
    // Below `lg` `<main>` is the one scroll container; a second one inside it traps touch scroll.
    expect(classes).toContain('lg:overflow-y-auto');
    expect(classes).toContain('lg:min-h-0');
    expect(classes).not.toContain('overflow-y-auto');
    expect(classes).not.toContain('min-h-0');
  });

  it('keeps a caller class beside its own', () => {
    render(
      <ScrollRegion label="Rows" className="gap-3">
        rows
      </ScrollRegion>,
    );
    expect(screen.getByRole('region', { name: 'Rows' })).toHaveClass('gap-3', 'rounded-md');
  });
});

describe('PageBody', () => {
  it('fills what the header leaves, as a region named for the page content', () => {
    render(<PageBody>body</PageBody>);
    const body = screen.getByRole('region', { name: 'Page content' });
    expect(body).toHaveClass('lg:flex-1', 'lg:overflow-y-auto');
    expect(body).toHaveTextContent('body');
  });

  it('takes a more specific label', () => {
    render(<PageBody label="Delivery sections">body</PageBody>);
    expect(screen.getByRole('region', { name: 'Delivery sections' })).toBeInTheDocument();
  });
});

describe('PageHeader', () => {
  it('names every screen in a large title, as iOS does, not only some of them', () => {
    render(
      <PageHeader title="Quarantine" subtitle="Tests held out" actions={<button>Add</button>} />,
    );
    const title = screen.getByRole('heading', { level: 1, name: 'Quarantine' });
    expect(title).not.toHaveClass('sr-only');
    expect(title).toHaveClass('text-3xl', 'font-bold');
  });

  it('keeps the context under the title, and the page actions beside it', () => {
    const { container } = render(
      <PageHeader title="Runs" subtitle="86 runs in shop" actions={<button>New</button>} />,
    );
    const row = container.querySelector('[data-page-toolbar]') as HTMLElement;
    expect(row).toContainElement(screen.getByRole('heading', { level: 1, name: 'Runs' }));
    expect(row).toContainElement(screen.getByRole('button', { name: 'New' }));
    expect(screen.getByText('86 runs in shop')).toBeVisible();
    expect(row).not.toContainElement(screen.getByText('86 runs in shop'));
  });

  it('keeps the toolbar clear of the page corner: beside it on a wide screen, under it on a phone', () => {
    // On a phone the corner's buttons take the top row and the large title sits under them,
    // as an iOS navigation bar does; a long title beside them would run underneath.
    const { container } = render(<PageHeader title="Runs" subtitle="86 runs" />);
    expect(container.querySelector('[data-page-toolbar]')).toHaveClass(
      'pt-12',
      'sm:pt-0',
      'sm:pe-40',
      'min-h-10',
    );
  });
});

it('switches segments by wheel while preserving browser zoom and boundaries', () => {
  const onChange = vi.fn();
  render(
    <Segmented
      label="Views"
      value="one"
      options={[
        { value: 'one', label: 'One' },
        { value: 'two', label: 'Two' },
      ]}
      onChange={onChange}
    />,
  );
  const group = screen.getByRole('group', { name: 'Views' });
  fireEvent.wheel(group, { deltaY: -100 });
  fireEvent.wheel(group, { deltaY: 100, ctrlKey: true });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.wheel(group, { deltaY: 100 });
  expect(onChange).toHaveBeenCalledWith('two');
  fireEvent.wheel(group, { deltaY: 100 });
  expect(onChange).toHaveBeenCalledTimes(1);
});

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

describe('Kpi', () => {
  it('says a missing reading in words at reading size, so "not measured" is never cut off', () => {
    render(<Kpi label="Avg duration" value="not measured" />);
    const words = screen.getByText('not measured');
    expect(words).toHaveClass('text-base', 'text-fg-muted');
    expect(words.className).not.toMatch(/text-(?:2xl|3xl)/u);
  });

  it('writes the figure in ink and puts its verdict colour on a mark beside the label', () => {
    const { container } = render(
      <Kpi label="Release readiness" value="No-go" tone="text-danger" />,
    );
    const figure = screen.getByTitle('No-go');
    expect(figure.closest('[class*="text-danger"]')).toBeNull();
    expect(container.querySelector('.bg-danger')).not.toBeNull();
  });

  it('draws no mark for a figure with no verdict', () => {
    const { container } = render(<Kpi label="Runs" value="3" />);
    expect(container.querySelector('[class*="bg-success"],[class*="bg-danger"]')).toBeNull();
  });
});
