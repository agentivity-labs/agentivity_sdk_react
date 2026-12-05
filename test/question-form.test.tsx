import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { QuestionForm } from '../src/artifacts/components/interaction/QuestionForm.js';
import { isoDate } from '../src/artifacts/components/interaction/Calendar.js';

function tomorrow(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
}

describe('QuestionForm', () => {
  it('defaults every question to a plain text field', () => {
    render(<QuestionForm props={{ questions: [{ id: 'name', label: 'Your name' }] }} />);
    expect(document.querySelector('input[type="text"]')).not.toBeNull();
    expect(document.querySelectorAll('input')).toHaveLength(1);
  });

  it('opens the calendar of Agentivity for a date question, and reports the answer as its ISO date', () => {
    const onSubmit = vi.fn();
    render(<QuestionForm props={{ questions: [{ id: 'start', label: 'Departure date', type: 'date' }], __onSubmit: onSubmit }} />);

    expect(document.querySelector('input[type="date"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Departure date' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(onSubmit).toHaveBeenCalledWith(`• Departure date → ${isoDate(tomorrow())}`, { start: { type: 'date', value: isoDate(tomorrow()) } });
  });

  it('renders a numeric field for a number question', () => {
    const onSubmit = vi.fn();
    render(<QuestionForm props={{ questions: [{ id: 'age', label: "Son's age", type: 'number' }], __onSubmit: onSubmit }} />);

    const input = document.querySelector('input[type="number"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    fireEvent.change(input, { target: { value: '17' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(onSubmit).toHaveBeenCalledWith("• Son's age → 17", { age: { type: 'number', value: 17 } });
  });

  it('renders Yes/No buttons for a boolean question, and reports the picked one', () => {
    const onSubmit = vi.fn();
    render(<QuestionForm props={{ questions: [{ id: 'car', label: 'Need a rental car?', type: 'boolean' }], __onSubmit: onSubmit }} />);

    expect(document.querySelector('input')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'No' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(onSubmit).toHaveBeenCalledWith('• Need a rental car? → No', { car: { type: 'boolean', value: false } });
  });

  it('offers the options of a choice question as buttons, and a multiline question as a text area', () => {
    const onSubmit = vi.fn();
    render(
      <QuestionForm
        props={{
          questions: [
            { id: 'platform', label: 'Platform', type: 'choice', options: ['LinkedIn', 'Instagram', 'X'] },
            { id: 'idea', label: 'Post idea', type: 'multiline' },
          ],
          __onSubmit: onSubmit,
        }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Instagram' }));
    fireEvent.change(document.querySelector('textarea') as HTMLTextAreaElement, { target: { value: 'Batch roasting\nonce a week' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(onSubmit).toHaveBeenCalledWith('• Platform → Instagram\n• Post idea → Batch roasting\nonce a week', {
      platform: { type: 'choice', value: 'Instagram' },
      idea: { type: 'text', value: 'Batch roasting\nonce a week' },
    });
  });

  it('an unknown type falls back to text, so a client ahead of an older SDK never breaks', () => {
    const onSubmit = vi.fn();
    render(<QuestionForm props={{ questions: [{ id: 'x', label: 'X', type: 'currency' }], __onSubmit: onSubmit }} />);

    const input = document.querySelector('input[type="text"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    fireEvent.change(input, { target: { value: 'EUR' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(onSubmit).toHaveBeenCalledWith('• X → EUR', { x: { type: 'text', value: 'EUR' } });
  });

  it('mixes types in one form and reports every answered question, skipping blanks', () => {
    const onSubmit = vi.fn();
    render(
      <QuestionForm
        props={{
          questions: [
            { id: 'dest', label: 'Destination', type: 'text' },
            { id: 'start', label: 'Departure date', type: 'date' },
            { id: 'travelers', label: 'Travelers', type: 'number' },
            { id: 'kids', label: 'Traveling with kids?', type: 'boolean' },
            { id: 'notes', label: 'Anything else?', type: 'text', required: false },
          ],
          __onSubmit: onSubmit,
        }}
      />,
    );

    expect(screen.getByText('Optional')).toBeTruthy();
    fireEvent.change(document.querySelector('input[type="text"]')!, { target: { value: 'Barcelona' } });
    fireEvent.click(screen.getByRole('button', { name: 'Departure date' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
    fireEvent.change(document.querySelector('input[type="number"]')!, { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(onSubmit).toHaveBeenCalledWith(['• Destination → Barcelona', `• Departure date → ${isoDate(tomorrow())}`, '• Travelers → 2', '• Traveling with kids? → Yes'].join('\n'), {
      dest: { type: 'text', value: 'Barcelona' },
      start: { type: 'date', value: isoDate(tomorrow()) },
      travelers: { type: 'number', value: 2 },
      kids: { type: 'boolean', value: true },
    });
  });
});
