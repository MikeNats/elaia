import { describe, expect, it } from 'vitest';
import { answeredMark, cardKey, cardLine, ThreadEntrySchema, type ThreadEntry } from '@/shared';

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

describe('an old chat line with a button Elaia no longer has', () => {
  it('loads, and only that button goes', () => {
    const line = {
      at: '2026-10-19T16:01:42.009Z',
      kind: 'needs-you',
      text: 'Needs you: QA passed, but not on this code.',
      shown: true,
      source: 'tool',
      actions: [{ kind: 'advance', label: 'Next step', value: 'T' }],
    };
    const parsed = ThreadEntrySchema.safeParse(line);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.text).toBe(line.text);
    expect(parsed.data?.actions).toEqual([]);
  });

  it('a terminal button from an older chat goes too; the line stays', () => {
    const line = {
      at: '2026-10-23T09:00:00Z',
      kind: 'needs-you',
      text: 'Needs you: no QA agent',
      shown: true,
      source: 'tool',
      actions: [
        {
          kind: 'terminal',
          label: 'Check it by hand',
          value: 'tool check T --review',
          thread: 'T',
        },
      ],
    };
    const parsed = ThreadEntrySchema.safeParse(line);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.text).toBe(line.text);
    expect(parsed.data?.actions).toEqual([]);
  });
});
