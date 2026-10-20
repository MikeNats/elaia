import { describe, expect, it } from 'vitest';
import { diffTicket } from '@/track';
import { makeTicket } from '../../support/ticket';

const at = '2026-10-20T10:00:00Z';
const ASK = {
  id: 'rounds',
  text: 'Review: 3 rounds, 2 problems left.',
  choices: [
    { id: 'more', label: 'Try 3 more rounds' },
    { id: 'stop', label: 'Stop here' },
  ],
};
const T = makeTicket().id;

describe('the ticket chat stays quiet: status lines are saved hidden', () => {
  it('found, coder, commits, checks, QA, review and PR lines are all hidden', () => {
    const qa = {
      state: 'running' as const,
      results: [{ id: 'AC-1', result: 'pass' as const, evidence: 'ok' }],
    };
    const changes = [
      diffTicket(undefined, makeTicket(), at),
      diffTicket(makeTicket(), makeTicket({ builder: 'running' }), at),
      diffTicket(makeTicket(), makeTicket({ commits: ['task 1'] }), at),
      diffTicket(makeTicket(), makeTicket({ checks: 'passed' }), at),
      diffTicket(makeTicket(), makeTicket({ qa }), at),
      diffTicket(
        makeTicket(),
        makeTicket({ review: { state: 'blocking', findings: ['bug'] } }),
        at,
      ),
      diffTicket(makeTicket(), makeTicket({ prUrl: 'https://github.com/x/y/pull/1' }), at),
    ];
    for (const entries of changes) {
      expect(entries.length).toBeGreaterThan(0);
      expect(entries.every((e) => !e.shown && e.source === 'tool')).toBe(true);
    }
  });
});

describe("the tool's question", () => {
  it('a new question is one card, with the tool own answers as buttons', () => {
    const entries = diffTicket(
      makeTicket(),
      makeTicket({ asks: ASK, waitsForYou: 'max rounds' }),
      at,
    );
    const shown = entries.filter((e) => e.shown);
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ kind: 'approval', text: ASK.text });
    expect(shown[0]?.actions).toEqual([
      { kind: 'tool-answer', label: 'Try 3 more rounds', value: 'rounds:more', thread: T },
      { kind: 'tool-answer', label: 'Stop here', value: 'rounds:stop', thread: T },
    ]);
  });

  it('the same question again: nothing new', () => {
    const asking = makeTicket({ asks: ASK, waitsForYou: 'max rounds' });
    expect(diffTicket(asking, asking, at)).toEqual([]);
  });

  it('first seen while it asks: the card comes too', () => {
    const asking = makeTicket({ asks: ASK, waitsForYou: 'max rounds' });
    expect(diffTicket(undefined, asking, at).some((e) => e.text === ASK.text)).toBe(true);
  });

  it('waiting with no question: the reason, and no Next step button', () => {
    const steps = [{ label: 'Check it by hand', command: 'tool check' }];
    const stuck = makeTicket({ waitsForYou: 'no QA agent', personSteps: steps });
    const [entry] = diffTicket(makeTicket(), stuck, at).filter((e) => e.shown);
    expect(entry).toMatchObject({ kind: 'needs-you', text: 'Needs you: no QA agent' });
    expect(entry?.actions?.map((a) => a.kind)).toEqual(['terminal']);
  });
});
