// What every Claude turn gets in --settings. The same text every turn, so Claude never loads the
// chat again; what one turn needs differently goes in its env.

// The tools that change files. Blocked while a background coder owns the worktree.
export const EDIT_TOOLS = ['Edit', 'Write', 'NotebookEdit'] as const;

// Blocks the edit tools when this turn's ELAIA_READ_ONLY is 1. A hook, not a removed tool: a
// changed tool list makes Claude load the whole chat again at full price.
const READ_ONLY_HOOK =
  '[ "$ELAIA_READ_ONLY" = 1 ] && { echo "A coder is working in these files, so they cannot be ' +
  'changed now. Try again once it finishes." >&2; exit 2; }; exit 0';

// The chat's live lines go in with each message, so they are never old. No file, no lines.
const LIVE_HOOK = 'f="$ELAIA_LIVE_FILE"; [ -n "$f" ] && [ -s "$f" ] && cat "$f"; exit 0';

// Elaia's own turns never add a co-author line to a commit.
export const SETTINGS = JSON.stringify({
  includeCoAuthoredBy: false,
  hooks: {
    UserPromptSubmit: [{ hooks: [{ type: 'command', command: LIVE_HOOK }] }],
    PreToolUse: [
      { matcher: EDIT_TOOLS.join('|'), hooks: [{ type: 'command', command: READ_ONLY_HOOK }] },
    ],
  },
});
