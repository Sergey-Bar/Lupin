import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusLine } from './StatusLine.js';

describe('StatusLine', () => {
  it.each([
    ['good', 'bg-success'],
    ['caution', 'bg-warning'],
    ['bad', 'bg-danger'],
  ] as const)('writes a %s value in ink, its colour on the mark beside it', (tone, fill) => {
    render(<StatusLine value="Solo" sentence="One person." tone={tone} data-testid="line" />);
    const word = screen.getByText('Solo');
    expect(word).toHaveClass('text-fg');
    expect(word.className).not.toMatch(/text-(?:success|warning|danger)/u);
    expect(screen.getByTestId('line').querySelector(`.${fill}`)).not.toBeNull();
  });
});
