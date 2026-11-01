import { describe, expect, it } from 'vitest';
import { ChatLineSchema, ENTRY_KINDS, type ChatLine } from '@/shared';

const AT = '2026-10-18T10:00:00Z';
const entry = (kind: ChatLine['kind'], text: string, extra = {}): ChatLine => ({
  at: AT,
  kind,
  text,
  shown: true,
  source: 'chat',
  ...extra,
});

describe('old saved chats stay readable', () => {
  it.each(['approval', 'answered', 'dropped', 'needs-you'] as const)('a %s line loads', (kind) => {
    expect(ENTRY_KINDS).toContain(kind);
    expect(ChatLineSchema.parse(entry(kind, 'x')).kind).toBe(kind);
  });

  it('an old card keeps its name and every button, the ones Elaia no longer has too', () => {
    const card = entry('approval', 'Pushed. Merge it?', {
      card: 'pushed',
      actions: [
        { kind: 'merge', label: 'Merge it', value: 'T' },
        { kind: 'close', label: 'Close ticket', value: 'T' },
        { kind: 'reply', label: 'No', value: 'No' },
        { kind: 'trust', label: 'Trust', value: 'h' },
      ],
    });
    expect(ChatLineSchema.parse(card)).toEqual(card);
  });

  it('a button no list knows goes, and the line stays', () => {
    const line = {
      at: '2026-10-19T16:01:42.009Z',
      kind: 'needs-you',
      text: 'Needs you: QA passed, but not on this code.',
      shown: true,
      source: 'tool',
      actions: [
        { kind: 'advance', label: 'Next step', value: 'T' },
        { kind: 'terminal', label: 'Check it by hand', value: 'tool check', thread: 'T' },
      ],
    };
    const parsed = ChatLineSchema.safeParse(line);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.text).toBe(line.text);
    expect(parsed.data?.actions).toEqual([]);
  });
});
