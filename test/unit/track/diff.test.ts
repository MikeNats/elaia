import { describe, expect, it } from 'vitest';
import { diffTicket } from '@/track';
import { makeTicket } from '../../support/ticket';

const at = '2026-10-13T10:00:00Z';
const texts = (entries: { text: string }[]) => entries.map((e) => e.text);

describe('diffTicket', () => {
  it('says a ticket was found the first time it is seen', () => {
    expect(texts(diffTicket(undefined, makeTicket(), at))).toEqual(['Ticket found — planned']);
  });

  it('reports nothing when nothing changed', () => {
    expect(diffTicket(makeTicket(), makeTicket(), at)).toEqual([]);
  });

  it('keeps a stage change in the details (the plain step lines say what happens)', () => {
    const entries = diffTicket(makeTicket(), makeTicket({ stage: 'building' }), at);
    expect(entries).toEqual([
      { at, kind: 'progress', text: 'Stage: building', shown: false, source: 'tool' },
    ]);
  });

  it('reports the coder starting; its end comes from the run files', () => {
    const running = makeTicket({ builder: 'running' });
    expect(texts(diffTicket(makeTicket(), running, at))).toEqual(['Coder started']);
    expect(diffTicket(running, makeTicket({ builder: 'done' }), at)).toEqual([]);
  });

  it('says needs-you or ready the first time a ticket is seen', () => {
    const ready = makeTicket({ stage: 'ready', summary: 'ready for you' });
    expect(texts(diffTicket(undefined, ready, at))).toEqual([
      'Ticket found — ready for you',
      '**Done.** The review is clean and QA is done. Create the pull request.',
    ]);
  });

  it('reports each new commit', () => {
    const before = makeTicket({ commits: ['task 1'] });
    const after = makeTicket({ commits: ['task 1', 'task 2'] });
    expect(texts(diffTicket(before, after, at))).toEqual(['Commit: task 2']);
  });

  it('reports QA results per criterion', () => {
    const qa = (result: 'pass' | 'fail') => ({
      state: 'running' as const,
      results: [{ id: 'AC-1', result, evidence: 'curl → 500' }],
    });
    const failed = diffTicket(makeTicket(), makeTicket({ qa: qa('fail') }), at);
    expect(failed[0]).toMatchObject({ kind: 'finding', text: 'QA AC-1 failed — curl → 500' });
    const passed = diffTicket(makeTicket({ qa: qa('fail') }), makeTicket({ qa: qa('pass') }), at);
    expect(passed[0]).toMatchObject({ kind: 'progress', text: 'QA AC-1 passed' });
  });

  it('reports new blocking review findings and a clean verdict', () => {
    const blocking = makeTicket({ review: { state: 'blocking', findings: ['a.ts:3 — bug'] } });
    expect(texts(diffTicket(makeTicket(), blocking, at))).toContain('Review: a.ts:3 — bug');
    const clean = makeTicket({ review: { state: 'clean', findings: [] } });
    expect(texts(diffTicket(blocking, clean, at))).toContain('Review clean');
  });

  it('says Done when the ticket is ready: try the app, then create the PR', () => {
    const qa = {
      state: 'passed' as const,
      results: [
        { id: 'AC-1', result: 'pass' as const, evidence: 'ok' },
        { id: 'AC-2', result: 'pass' as const, evidence: 'ok' },
      ],
    };
    const ready = makeTicket({ stage: 'ready', qa, appUrl: 'http://localhost:4170' });
    const entry = diffTicket(makeTicket(), ready, at).find((e) => e.kind === 'approval');
    expect(entry).toMatchObject({
      kind: 'approval',
      text: '**Done.** The review is clean and QA passed 2 of 2 checks. Try it yourself, then create the pull request.',
    });
    expect(entry?.actions).toEqual([
      { kind: 'open-app', label: 'Open the app', value: 'http://localhost:4170' },
      { kind: 'push', label: 'Create the PR', value: '2026-10-13-add-csv-export' },
    ]);
    const testing = diffTicket(makeTicket(), makeTicket({ stage: 'testing' }), at);
    expect(testing.some((e) => e.text.startsWith('**Done.**'))).toBe(false);
  });

  it('flags needs-you with the reason', () => {
    const stuck = makeTicket({ waitsForYou: 'checks failed' });
    expect(diffTicket(makeTicket(), stuck, at)[0]).toMatchObject({
      kind: 'needs-you',
      text: 'Needs you: checks failed',
    });
  });

  it('reports a PR and the close', () => {
    const pr = makeTicket({ prUrl: 'https://github.com/x/y/pull/1' });
    expect(texts(diffTicket(makeTicket(), pr, at))).toEqual([
      'PR opened: https://github.com/x/y/pull/1',
    ]);
    const closed = diffTicket(pr, { ...pr, stage: 'closed' }, at).filter((e) => e.shown);
    expect(texts(closed)).toEqual(['Ticket closed']);
  });
});
