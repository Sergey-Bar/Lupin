import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Button } from './Button/Button.js';
import { Input } from './Input/Input.js';
import { Select } from './Select/Select.js';
import { Textarea } from './Textarea/Textarea.js';

/**
 * Every default-size control is 44px tall, and its shape says what it is (glass redesign, v4,
 * after iOS): a button is a capsule, a field is a 12px rounded rectangle.
 *
 * 44px is the touch target WCAG 2.5.5 and Apple's HIG name. The capsule is what an iOS
 * button is; a field drawn as a capsule reads as a search bar, and one drawn at the 24px pane
 * radius reads as a card with a cursor in it, so fields keep their own smaller radius.
 *
 * One test across the controls rather than one per component, because the claim is that
 * they agree — a Button at 44px beside a Select at 40px is the defect, whichever is right.
 */
describe('the default control shape', () => {
  const controls = [
    ['Button', () => render(<Button>Save</Button>), () => screen.getByRole('button')],
    ['Input', () => render(<Input aria-label="Name" />), () => screen.getByRole('textbox')],
    [
      'Select',
      () => render(<Select aria-label="Branch" options={[{ value: 'main', label: 'main' }]} />),
      () => screen.getByRole('combobox'),
    ],
  ] as const;

  it.each(controls)('draws %s 44px tall', (_name, mount, find) => {
    mount();
    expect(find()).toHaveClass('h-11');
  });

  it('draws a Button as a capsule', () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole('button')).toHaveClass('rounded-full');
  });

  it.each(controls.slice(1))('draws %s at the field radius', (_name, mount, find) => {
    mount();
    expect(find()).toHaveClass('rounded-xl');
    expect(find()).not.toHaveClass('rounded-full');
  });

  it('draws a Textarea at the field radius', () => {
    render(<Textarea aria-label="Notes" />);
    expect(screen.getByRole('textbox')).toHaveClass('rounded-xl');
  });
});
