import { describe, expect, it } from 'vitest';
import { brief } from '@/planmap/brief';
import { MAX, mapProblems, mapWarnings } from '@/planmap/checks/mapChecks';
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

  it('takes its size numbers from the checks, and says they are aims', () => {
    expect(text).toContain(`At most ${MAX.nodes} nodes`);
    expect(text).toContain(`At most ${MAX.areas} areas`);
    expect(text).toContain(`1 to ${MAX.steps} steps`);
    expect(text).toContain(`1 to ${MAX.checks} points`);
    expect(text).toContain(`${MAX.line} characters`);
    expect(text).toContain('a warning, not a refusal');
  });

  it('says a task that changes no file has an empty parts list', () => {
    expect(text).toContain('empty "parts" list');
  });

  it('says where to write the draft, and how to name files and test files', () => {
    expect(text).toContain('outside the repo');
    expect(text).toContain('exactly as on the plan line');
    expect(text).toContain('each file is its own node');
    expect(text).toContain('named "Tests"');
    expect(text).toContain('Every new or changed node must be a part of some task');
  });

  it('tells the person running a trial how to make the brief for a built plan', () => {
    expect(text).toContain('elaia map make <plan> --commit <ref>');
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
