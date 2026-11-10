// The tools that change files. Blocked while a background coder owns the worktree.
export const EDIT_TOOLS = ['Edit', 'Write', 'NotebookEdit'] as const;

// Blocks the edit tools, MCP tools and EnterWorktree while the chat's read-only flag file (next to
// its live file) exists. A hook and a file, not a removed tool or an env: either loses the cache.
export const READ_ONLY_HOOK =
  'f="$ELAIA_LIVE_FILE"; [ -n "$f" ] && [ -e "${f%.txt}.read-only" ] && { echo "A coder is ' +
  'working in these files, so they cannot be changed now. Try again once it finishes." >&2; ' +
  'exit 2; }; exit 0';

// Every MCP tool but those of the tool's read-only servers: those still work while a coder works.
const escaped = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const mcpMatcher = (readOnly: string[]) =>
  readOnly.length === 0 ? 'mcp__.*' : `mcp__(?!(${readOnly.map(escaped).join('|')})__).*`;
