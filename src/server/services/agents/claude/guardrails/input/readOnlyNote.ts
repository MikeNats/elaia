import type { ClaudeReply } from '@/server/services/agents/claude/start/startClaude';

const READ_ONLY_NOTE =
  'Elaia: a coder is working in these files right now. Do not change any file in this turn; ' +
  'the edit tools are blocked until it finishes.';

// This turn's live lines: the caller's, and the read-only note while a coder owns the files.
export function liveTextOf(turn: Pick<ClaudeReply, 'liveText' | 'readOnly'>): string {
  return [turn.liveText, turn.readOnly ? READ_ONLY_NOTE : null].filter(Boolean).join('\n\n');
}
