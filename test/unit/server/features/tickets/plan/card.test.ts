import { describe, expect, it } from 'vitest';
import { planCard } from '@/server/features/tickets/plan/card';
import { makeTicket } from '../../../../../support/ticket';

describe('the plan card', () => {
  it('names no file path, and has an Open the plan button', () => {
    const t = makeTicket({ started: false, stage: 'planning' });
    const file = 'docs/faketool/2026-10-13-add-csv-export/plan.md';
    const card = planCard(t, { file, at: Date.now(), facts: ['- Goal: csv export', '- 1 task'] });
    expect(card.text).not.toContain(file);
    expect(card.text).not.toContain('docs/');
    expect(card.actions.map((a) => a.label)).toEqual(['Build', 'Change it', 'Open the plan']);
    expect(card.actions.at(-1)).toMatchObject({ kind: 'open-file', value: file });
  });
});
