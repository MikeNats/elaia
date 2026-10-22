import { describe, expect, it } from 'vitest';
import { TicketSchema } from '@/shared';
import { makeTicket } from '../../support/ticket';

describe('QA notes on a ticket', () => {
  it('are optional, and kept when the tool sends them', () => {
    expect(TicketSchema.safeParse(makeTicket()).success).toBe(true);
    const qa = {
      state: 'passed' as const,
      results: [],
      notes: ['A share over 100% may be a bug.'],
    };
    expect(TicketSchema.parse(makeTicket({ qa })).qa.notes).toEqual([
      'A share over 100% may be a bug.',
    ]);
  });
});
