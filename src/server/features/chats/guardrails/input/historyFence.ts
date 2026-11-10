import type { ChatLine } from '@/shared';

const speaker = (e: ChatLine) =>
  e.kind === 'you' ? 'User' : e.source === 'tool' ? 'Elaia' : 'Agent';

// Marked blocks, not a "User: / Agent:" script: a script invites the model to write the next line.
export function fencedHistory(tail: ChatLine[]): string[] {
  if (tail.length === 0) return [];
  return [
    '',
    '<earlier-conversation oldest-first>',
    ...tail.map((e) => `[${speaker(e)}] ${e.text}`),
    '</earlier-conversation>',
  ];
}
