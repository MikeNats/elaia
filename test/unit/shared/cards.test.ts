import { describe, expect, it } from 'vitest';
import {
  answeredMark,
  cardKey,
  cardLine,
  ChatLineSchema,
  isCard,
  liveActions,
  type ChatLine,
} from '@/shared';

const AT = '2026-10-18T10:00:00Z';
const entry = (kind: ChatLine['kind'], text: string, extra = {}): ChatLine => ({
  at: AT,
  kind,
  text,
  shown: true,
  source: 'chat',
  ...extra,
});
const merge = entry('approval', 'Merge it?', {
  actions: [{ kind: 'merge', label: 'M', value: 'h' }],
});
const setup = entry('approval', 'Close it?', {
  actions: [{ kind: 'close', label: 'S', value: 'p' }],
});
const asked = entry('question', 'Go on?', {
  actions: [{ kind: 'reply', label: 'Yes', value: 'y' }],
});
const link = entry('progress', 'Epic made', {
  actions: [{ kind: 'open', label: 'O', value: 'e' }],
});

describe('old buttons Elaia no longer has', () => {
  const old = entry('approval', 'Trust it?', {
    actions: [{ kind: 'trust', label: 'T', value: 'h' }],
  });

  it('stay readable, so the line and its key stay the same', () => {
    const parsed = ChatLineSchema.parse(old);
    expect(parsed.actions).toEqual(old.actions);
    expect(cardKey(parsed)).toBe(cardKey(old));
  });

  it('make no card, and show nothing', () => {
    expect(isCard(old)).toBe(false);
    expect(liveActions(old)).toEqual([]);
    expect(cardLine([old, setup])).toEqual({ open: 1, waiting: [], dropped: [] });
  });

  it('an old Allow card shows no No button either, and never holds the line', () => {
    const allow = entry('approval', 'Claude needs your OK', {
      actions: [
        { kind: 'allow', label: 'Allow and retry', value: 'Write' },
        { kind: 'reply', label: 'No', value: 'No' },
      ],
    });
    expect(ChatLineSchema.parse(allow).actions).toEqual(allow.actions);
    expect(isCard(allow)).toBe(false);
    expect(liveActions(allow)).toEqual([]);
    expect(cardLine([allow, setup])).toEqual({ open: 1, waiting: [], dropped: [] });
  });

  it("an old 'needs-you' line still loads", () => {
    expect(ChatLineSchema.parse(entry('needs-you', 'x')).kind).toBe('needs-you');
  });
});

describe('cardLine', () => {
  it('opens the first card not answered; the later ones wait', () => {
    expect(cardLine([merge, entry('agent', 'hi'), setup])).toEqual({
      open: 0,
      waiting: [2],
      dropped: [],
    });
  });

  it('a mark closes its card, and the next one opens', () => {
    expect(cardLine([merge, setup, answeredMark(AT, merge)])).toEqual({
      open: 1,
      waiting: [],
      dropped: [],
    });
  });

  it('a card that no longer fits is dropped: closed, and listed so the chat hides it', () => {
    expect(cardLine([merge, answeredMark(AT, merge, true), setup])).toEqual({
      open: 2,
      waiting: [],
      dropped: [0],
    });
  });

  it('a mark closes one card made before it, never the same card made again later', () => {
    const again = { ...merge };
    expect(cardLine([merge, answeredMark(AT, merge), again])).toEqual({
      open: 2,
      waiting: [],
      dropped: [],
    });
  });

  it('your message answers the agent question, but not an Elaia card', () => {
    expect(cardLine([asked, merge, entry('you', 'yes')])).toEqual({
      open: 1,
      waiting: [],
      dropped: [],
    });
    expect(cardLine([merge, entry('you', 'what is this?')])).toEqual({
      open: 0,
      waiting: [],
      dropped: [],
    });
  });

  it('a link to another chat is not a card', () => {
    expect(cardLine([link])).toEqual({ open: -1, waiting: [], dropped: [] });
  });

  it('names a card by its time, text and buttons', () => {
    const other = { ...merge, actions: [{ kind: 'merge' as const, label: 'M', value: 'h2' }] };
    expect(cardKey(merge)).not.toBe(cardKey(other));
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
    const parsed = ChatLineSchema.safeParse(line);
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
    const parsed = ChatLineSchema.safeParse(line);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.text).toBe(line.text);
    expect(parsed.data?.actions).toEqual([]);
  });
});
