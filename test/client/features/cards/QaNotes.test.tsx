import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { QaNotes } from '@/client/features/cards/QaNotes';
import { makeTicket } from '../../../support/ticket';

afterEach(cleanup);

describe('QA notes on the right', () => {
  it('lists each note, and shows nothing when there are none', () => {
    const qa = {
      state: 'passed' as const,
      results: [],
      notes: ['A share over 100% may be a bug.'],
    };
    render(<QaNotes ticket={makeTicket({ qa })} />);
    expect(screen.getByText('QA notes')).toBeTruthy();
    expect(screen.getByText('A share over 100% may be a bug.')).toBeTruthy();
    cleanup();
    const { container } = render(<QaNotes ticket={makeTicket()} />);
    expect(container.textContent).toBe('');
  });
});
