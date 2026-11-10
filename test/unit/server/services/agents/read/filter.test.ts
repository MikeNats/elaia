import { describe, expect, it } from 'vitest';
import { toLines } from '@/server/services/agents/output/forwardToChat';

const at = '2026-10-13T10:00:00Z';

describe('filter', () => {
  it('shows agent text', () => {
    expect(toLines({ kind: 'text', text: 'Done.' }, at)).toEqual([
      { at, kind: 'agent', text: 'Done.', shown: true, source: 'chat' },
    ]);
  });

  it('marks a question', () => {
    expect(toLines({ kind: 'text', text: 'Which table should it use?' }, at)[0]?.kind).toBe(
      'question',
    );
  });

  it('a (y/n) prompt stays plain text: no approval, no buttons', () => {
    const [entry] = toLines({ kind: 'text', text: 'Start the coder on this plan? (y/n)' }, at);
    expect(entry?.kind).toBe('agent');
    expect(entry?.actions).toBeUndefined();
  });

  // A message ending in a yes/no question is a plain question: you answer by typing.
  it('a message ending in a yes/no question stays plain text, no buttons', () => {
    const text =
      '**The design**\n- farewell(name) returns "Goodbye, name!"\n\nDoes this look right?';
    const [entry] = toLines({ kind: 'text', text }, at);
    expect(entry).toMatchObject({ kind: 'question', shown: true });
    expect(entry?.actions).toBeUndefined();
    for (const q of ['Shall I go on?', 'Is this OK?', '**Should I start the coder?**'])
      expect(toLines({ kind: 'text', text: q }, at)[0]?.actions, q).toBeUndefined();
  });

  it('an open question stays a question you answer by typing', () => {
    for (const q of ['Which table should it use?', 'What name do you want for it?']) {
      const [entry] = toLines({ kind: 'text', text: q }, at);
      expect(entry?.kind).toBe('question');
      expect(entry?.actions, q).toBeUndefined();
    }
  });

  it('hides tool calls and their results behind details', () => {
    const tool = toLines({ kind: 'tool', name: 'Read', summary: 'a.ts' }, at);
    const result = toLines({ kind: 'tool-result', isError: false, text: 'ok' }, at);
    expect([...tool, ...result].map((e) => e.shown)).toEqual([false, false]);
    expect(tool[0]?.text).toBe('Read — a.ts');
  });

  it('drops session events', () => {
    expect(toLines({ kind: 'session', sessionId: 's' }, at)).toEqual([]);
  });

  it('a refused tool brings no card: the agent says so in its own words', () => {
    const done = {
      kind: 'done',
      sessionId: 's',
      isError: false,
      tokens: null,
      error: null,
    } as const;
    expect(toLines(done, at)).toEqual([]);
  });

  it('shows a failed turn as an error', () => {
    const entries = toLines(
      { kind: 'done', sessionId: null, isError: true, tokens: null, error: 'boom' },
      at,
    );
    expect(entries).toEqual([{ at, kind: 'error', text: 'boom', shown: true, source: 'chat' }]);
  });
});
