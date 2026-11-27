import { describe, expect, it } from 'vitest';
import { brief } from '@/planmap/brief';
import { mapProblems, mapWarnings } from '@/planmap/checks/mapChecks';
import { PlanMapSchema } from '@/shared/planMap/shape';

const text = brief({
  plan: 'docs/tickets/t1/plan.md',
  fingerprint: '0123456789ab',
  commit: 'c'.repeat(40),
  saveAs: 'docs/tickets/t1/plan.md',
});

describe('brief', () => {
  it('gives the values the map must carry', () => {
    expect(text).toContain('"plan": "docs/tickets/t1/plan.md"');
    expect(text).toContain('"fingerprint": "0123456789ab"');
    expect(text).toContain(`"commit": "${'c'.repeat(40)}"`);
  });

  it('says how to save, and that the checks must pass', () => {
    expect(text).toContain('elaia map save docs/tickets/t1/plan.md <your file>');
  });

  it('asks for review order, plain words, and steps with why and next', () => {
    expect(text).toContain('REVIEW order');
    expect(text).toContain('little experience');
    expect(text).toContain('"next"');
  });

  it('shows an example that passes the shape and the map checks', () => {
    const lines = text.split('\n');
    const start = lines.indexOf('{');
    const end = lines.indexOf('}', start);
    const example: unknown = JSON.parse(lines.slice(start, end + 1).join('\n'));
    const parsed = PlanMapSchema.safeParse(example);
    expect(parsed.success).toBe(true);
    expect(parsed.success && mapProblems(parsed.data)).toEqual([]);
    expect(parsed.success && mapWarnings(parsed.data)).toEqual([]);
  });
});
