import { describe, expect, it } from 'vitest';
import { nextFor } from '@/app/nextActions';
import { makeTicket } from '../../support/ticket';

const ID = '2026-10-13-add-csv-export';
const labels = (t: Parameters<typeof nextFor>[0], planWritten = false) =>
  nextFor(t, planWritten)?.actions.map((a) => a.label) ?? null;

describe('the next step a ticket chat shows at its bottom', () => {
  it('shows nothing to press while the tool works', () => {
    const next = nextFor(makeTicket({ working: true, summary: 'review run=running' }), false);
    expect(next).toEqual({
      text: 'Working: review run=running. Progress shows here.',
      actions: [],
    });
  });

  it('asks you to push only when the ticket is ready', () => {
    expect(labels(makeTicket({ stage: 'ready' }))).toEqual(['Push it']);
    expect(labels(makeTicket({ stage: 'testing' }))).toEqual(['Next step']);
  });

  it('after a push: merge and close, or close once the pull request is open', () => {
    expect(labels(makeTicket({ stage: 'pushed' }))).toEqual(['Merge it', 'Close ticket']);
    const pr = makeTicket({ stage: 'pushed', prUrl: 'https://github.com/x/y/pull/1' });
    expect(labels(pr)).toEqual(['Close ticket']);
    expect(nextFor(pr, false)?.text).toContain('Merge it on GitHub');
  });

  it('when it waits for you: the reason, the steps only you may do, and Next step', () => {
    const t = makeTicket({
      waitsForYou: 'QA could not check AC-4',
      personSteps: [{ label: 'Skip AC-4 (QA could not check it)', command: 'x' }],
    });
    expect(nextFor(t, false)).toEqual({
      text: 'Waits for you: QA could not check AC-4',
      actions: [
        { kind: 'terminal', label: 'Skip AC-4 (QA could not check it)', value: 'x', thread: ID },
        { kind: 'advance', label: 'Next step', value: ID },
      ],
    });
  });

  it('while planning: Start the coder once the plan is written', () => {
    const planning = makeTicket({ started: false, stage: 'planning' });
    expect(labels(planning)).toEqual([]);
    expect(labels(planning, true)).toEqual(['Start the coder']);
  });

  it('shows nothing for a closed ticket', () => {
    expect(nextFor(makeTicket({ stage: 'closed' }), false)).toBeNull();
  });
});
