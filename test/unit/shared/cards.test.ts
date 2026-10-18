import { describe, expect, it } from 'vitest';
import { answeredMark, cardKey, cardLine, type ThreadEntry } from '@/shared';

const AT = '2026-10-18T10:00:00Z';
const entry = (kind: ThreadEntry['kind'], text: string, extra = {}): ThreadEntry => ({
  at: AT,
  kind,
  text,
  shown: true,
  source: 'chat',
  ...extra,
});
const trust = entry('approval', 'Trust it?', {
  actions: [{ kind: 'trust', label: 'T', value: 'h' }],
});
const setup = entry('approval', 'Set up?', {
  actions: [{ kind: 'setup', label: 'S', value: '/p' }],
});
const asked = entry('question', 'Go on?', {
  actions: [{ kind: 'reply', label: 'Yes', value: 'y' }],
});
const link = entry('progress', 'Epic made', {
  actions: [{ kind: 'open', label: 'O', value: 'e' }],
});

describe('cardLine', () => {
  it('opens the first card not answered; the later ones wait', () => {
    expect(cardLine([trust, entry('agent', 'hi'), setup])).toEqual({
      open: 0,
      waiting: [2],
      dropped: [],
    });
  });

  it('a mark closes its card, and the next one opens', () => {
    expect(cardLine([trust, setup, answeredMark(AT, trust)])).toEqual({
      open: 1,
      waiting: [],
      dropped: [],
    });
  });

  it('a card that no longer fits is dropped: closed, and listed so the chat hides it', () => {
    expect(cardLine([trust, answeredMark(AT, trust, true), setup])).toEqual({
      open: 2,
      waiting: [],
      dropped: [0],
    });
  });

  it('a mark closes one card made before it, never the same card made again later', () => {
    const again = { ...trust };
    expect(cardLine([trust, answeredMark(AT, trust), again])).toEqual({
      open: 2,
      waiting: [],
      dropped: [],
    });
  });

  it('your message answers the agent question, but not an Elaia card', () => {
    expect(cardLine([asked, trust, entry('you', 'yes')])).toEqual({
      open: 1,
      waiting: [],
      dropped: [],
    });
    expect(cardLine([trust, entry('you', 'what is this?')])).toEqual({
      open: 0,
      waiting: [],
      dropped: [],
    });
  });

  it('a link to another chat is not a card', () => {
    expect(cardLine([link])).toEqual({ open: -1, waiting: [], dropped: [] });
  });

  it('names a card by its time, text and buttons', () => {
    const other = { ...trust, actions: [{ kind: 'trust' as const, label: 'T', value: 'h2' }] };
    expect(cardKey(trust)).not.toBe(cardKey(other));
  });
});
