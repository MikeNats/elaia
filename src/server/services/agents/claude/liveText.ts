import type { ClaudeReply } from './start';

const READ_ONLY_NOTE =
  'Elaia: a coder is working in these files right now. Do not change any file in this turn; ' +
  'the edit tools are blocked until it finishes.';

// This turn's live lines: the caller's, and the read-only note while a coder owns the files.
export function liveTextOf(turn: Pick<ClaudeReply, 'liveText' | 'coderNote' | 'readOnly'>): string {
  const coderNote = turn.coderNote ?? turn.readOnly;
  return [turn.liveText, coderNote ? READ_ONLY_NOTE : null].filter(Boolean).join('\n\n');
}
