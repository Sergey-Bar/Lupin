import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PageBody, PageHeader, ScrollRegion, Segmented } from './kit.js';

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

describe('PageHeader, headerless', () => {
  it('names the screen in an h1 that only a screen reader reads, and shows no large title', () => {
    render(<PageHeader title="Runs" subtitle="86 runs in shop" actions={<button>New</button>} />);
    const title = screen.getByRole('heading', { level: 1, name: 'Runs' });
    expect(title).toHaveClass('sr-only');
    expect(title.className).not.toMatch(/\btext-(2xl|3xl)\b/u);
  });

  it('keeps the context and the page actions, on one quiet row', () => {
    render(<PageHeader title="Runs" subtitle="86 runs in shop" actions={<button>New</button>} />);
    expect(screen.getByText('86 runs in shop')).toBeVisible();
    expect(screen.getByRole('button', { name: 'New' })).toBeVisible();
  });

  it('draws nothing visible for a page with no context and no actions', () => {
    const { container } = render(<PageHeader title="Runs" />);
    expect(container.querySelector('[data-page-toolbar]')).toBeNull();
  });

  it('shows the title only when the page asks, for a greeting rather than a tab name', () => {
    render(<PageHeader title="Good evening" visibleTitle />);
    const title = screen.getByRole('heading', { level: 1, name: 'Good evening' });
    expect(title).not.toHaveClass('sr-only');
  });

  it('puts a shown title and the page controls on one row, the guide’s space kept at its end', () => {
    const { container } = render(
      <PageHeader title="Good evening" visibleTitle actions={<button>Triage</button>} />,
    );
    const row = container.querySelector('[data-page-toolbar]') as HTMLElement;
    expect(row).toContainElement(screen.getByRole('heading', { level: 1, name: 'Good evening' }));
    expect(row).toContainElement(screen.getByRole('button', { name: 'Triage' }));
    expect(row).toHaveClass('pe-12', 'min-h-10');
  });

  it('keeps the toolbar clear of the page guide at the end of the row', () => {
    const { container } = render(<PageHeader title="Runs" subtitle="86 runs" />);
    expect(container.querySelector('[data-page-toolbar]')).toHaveClass('pe-12', 'min-h-10');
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
