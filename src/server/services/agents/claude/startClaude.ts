import { type AgentRunner, type AgentEvent, failed } from '@/server/services/agents/chatAgent';
import { eventsOf, readLine, tokensSoFar } from './readClaudeLine';
import { agentsOf } from './subagents';
import type { ChatTools } from '@/server/services/workflow/pluginCalls';

export interface ClaudeReply {
  bin: string;
  // Null starts a new session. Sessions belong to one folder; they do not resume elsewhere.
  sessionId: string | null;
  permissionMode: string;
  allowedTools: string[];
  // Edits are blocked: a background coder owns the files.
  readOnly: boolean;
  // More tools to deny, as Claude permission rules (e.g. `Edit(.worktrees/**)`).
  denyRules?: string[];
  // Added to Claude's system prompt. Only text that rarely changes: a changed system prompt makes
  // Claude read the whole chat again, so changing text goes in liveText.
  extraSystemPrompt?: string;
  // What changes from turn to turn. Sent with the message, so the system prompt stays the same.
  liveText?: string;
  // The file the live hook prints. Written by the caller before the turn starts.
  liveFile?: string;
  // The chat's own name, for `elaia setting`: its card shows in this chat.
  thread?: string;
  // More folders Claude may use, outside the one it runs in (the spec and plan, say).
  addDirs?: string[];
  // The only built-in tools this turn has. Left out: all of them.
  tools?: string[];
  // The model you picked for this chat; "default" or none leaves it to Claude.
  model?: string;
  // The effort you picked for this chat; "default" or none leaves it to Claude.
  effort?: string;
  prompt: string;
  // Photos sent with your words, as real images.
  images?: ClaudeImage[];
  // Debug mode: its thinking comes in short, so the debug log keeps it.
  debug?: boolean;
  // MCP servers and hooks the workflow tool gives this chat.
  chatTools?: ChatTools | null;
}

// Tools that need Claude Code's own window. In a chat panel they can only fail, again and again.
const WINDOW_ONLY_TOOLS = ['AskUserQuestion'] as const;

export function claudeArgs(turn: ClaudeReply): string[] {
  // The coder's own words come too, on lines with its parent id: the chat skips them.
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--forward-subagent-text'];
  args.push('--settings', settingsFor(turn.chatTools));
  const servers = turn.chatTools?.servers ?? {};
  if (Object.keys(servers).length > 0) {
    args.push('--mcp-config', JSON.stringify({ mcpServers: servers }));
  }
  // Each message is one JSON line on stdin, with its photos: so a claude can stay open for more.
  args.push('--input-format', 'stream-json');
  args.push('--permission-mode', turn.permissionMode);
  if (turn.sessionId) args.push('--resume', turn.sessionId);
  if (turn.allowedTools.length > 0) args.push('--allowedTools', turn.allowedTools.join(','));
  const denied = [...WINDOW_ONLY_TOOLS, ...(turn.denyRules ?? [])];
  if (denied.length > 0) args.push('--disallowedTools', denied.join(','));
  if (turn.extraSystemPrompt) args.push('--append-system-prompt', turn.extraSystemPrompt);
  // Rendered fresh each turn, so new rules reach old chats too (cache kept; tested 2026-10-31).
  args.push('--system-prompt-snapshot', 'off');
  if (turn.addDirs && turn.addDirs.length > 0) args.push('--add-dir', ...turn.addDirs);
  if (turn.tools) args.push('--tools', turn.tools.join(','));
  if (turn.model && turn.model !== 'default') args.push('--model', turn.model);
  if (turn.effort && turn.effort !== 'default') args.push('--effort', turn.effort);
  if (turn.debug) args.push('--thinking-display', 'summarized');
  return args;
}

// A tool's command may run long in a chat turn (its checks, say). Claude's own cap is 10 min.
const BASH_MAX_MS = String(30 * 60_000);

// The same on every turn of a chat: a changed env starts a new claude. claude.ai connectors are
// off: they join a few seconds late, and the changed tool list loses the cache.
const turnEnv = (turn: ClaudeReply) => ({
  BASH_MAX_TIMEOUT_MS: BASH_MAX_MS,
  ELAIA_LIVE_FILE: turn.liveFile ?? '',
  ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
  // Claude says when it works and when it is idle: a working claude is never closed.
  CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1',
  // Tells a workflow tool which agent runs this chat.
  ELAIA_AGENT: 'claude',
  ELAIA_THREAD: turn.thread ?? '',
});

export function claudeRunner(turn: ClaudeReply): AgentRunner {
  let sawResult = false;
  const running = new Set<string>();
  const calls = new Map<string, Record<string, unknown>>();
  return {
    command: turn.bin,
    args: claudeArgs(turn),
    env: turnEnv(turn),
    input: userLine(turn.prompt, turn.images),
    parseLine(raw: string): AgentEvent[] {
      const line = readLine(raw);
      if (!line) return [];
      const spent = tokensSoFar(line, calls);
      const live = [...agentsOf(line, running), ...(spent ? [spent] : [])];
      const events = eventsOf(line);
      sawResult ||= events.some((e) => e.kind === 'done');
      return [...live, ...events];
    },
    finish(exitCode, stderr) {
      return sawResult ? [] : [failed(exitCode, stderr, 'claude')];
    },
  };
}

// The tools that change files. Blocked while a background coder owns the worktree.
export const EDIT_TOOLS = ['Edit', 'Write', 'NotebookEdit'] as const;

// Blocks the edit tools, MCP tools and EnterWorktree while the chat's read-only flag file (next to
// its live file) exists. A hook and a file, not a removed tool or an env: either loses the cache.
const READ_ONLY_HOOK =
  'f="$ELAIA_LIVE_FILE"; [ -n "$f" ] && [ -e "${f%.txt}.read-only" ] && { echo "A coder is ' +
  'working in these files, so they cannot be changed now. Try again once it finishes." >&2; ' +
  'exit 2; }; exit 0';

// git commit in the Bash call on stdin (JSON): at the start, or after && || ; | & or a new line,
// past VAR=value, with or without -C <dir>. A quoted "; git commit" also counts: safe side.
const GIT_COMMIT = String.raw`("command": *"|&&|\|\||;|\||&|\\n) *([A-Za-z_][A-Za-z0-9_]*=[^ ]* +)*git +(-C +(\\"[^"]*\\"|[^ ;&|"]+) +)?commit( |"|\\|;|&|\||$)`;

// Blocks git commit while the chat's No commit flag file exists. A hook and a file, not deny
// rules: changed rules would restart the chat's claude.
const NO_COMMIT_HOOK =
  'f="$ELAIA_LIVE_FILE"; [ -n "$f" ] && [ -e "${f%.txt}.no-commit" ] || exit 0; ' +
  `grep -Eq '${GIT_COMMIT}' && { echo "No commit is on in this chat, so it cannot commit. ` +
  'I commit myself, or press Commit all now." >&2; exit 2; }; exit 0';

// The chat's live lines go in with each message, so they are never old. No file, no lines.
const LIVE_HOOK = 'f="$ELAIA_LIVE_FILE"; [ -n "$f" ] && [ -s "$f" ] && cat "$f"; exit 0';

const hook = (command: string) => ({ hooks: [{ type: 'command', command }] });

// Every MCP tool but those of the tool's read-only servers: those still work while a coder works.
const escaped = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const mcpMatcher = (readOnly: string[]) =>
  readOnly.length === 0 ? 'mcp__.*' : `mcp__(?!(${readOnly.map(escaped).join('|')})__).*`;

// Elaia's own turns never add a co-author line to a commit. No sandbox of Claude's own: one cannot
// start inside Elaia's lock, which keeps the files. Off even when your own settings turn it on.
export function settingsFor(tools?: ChatTools | null): string {
  const PreToolUse = [
    { matcher: [...EDIT_TOOLS, 'EnterWorktree'].join('|'), ...hook(READ_ONLY_HOOK) },
    // Its own entry: a matcher with regex characters would also catch TodoWrite via Write.
    { matcher: mcpMatcher(tools?.readOnly ?? []), ...hook(READ_ONLY_HOOK) },
    { matcher: 'Bash', ...hook(NO_COMMIT_HOOK) },
    ...(tools?.hooks ?? []).map((h) => ({ matcher: h.matcher, ...hook(h.command) })),
  ];
  return JSON.stringify({
    includeCoAuthoredBy: false,
    hooks: { UserPromptSubmit: [hook(LIVE_HOOK)], PreToolUse },
    sandbox: { enabled: false },
  });
}

// A photo for Claude: its type and its base64 data.
export interface ClaudeImage {
  mediaType: string;
  data: string;
}

// Your words, then one block per photo.
const content = (text: string, images: ClaudeImage[]) => [
  { type: 'text', text },
  ...images.map((i) => ({
    type: 'image',
    source: { type: 'base64', media_type: i.mediaType, data: i.data },
  })),
];

// One message on stdin (--input-format stream-json), with or without photos: the shape Claude's
// own SDK sends.
export function userLine(text: string, images: ClaudeImage[] = []): string {
  const message = { role: 'user', content: content(text, images) };
  return `${JSON.stringify({ type: 'user', message, parent_tool_use_id: null, session_id: '' })}\n`;
}

const READ_ONLY_NOTE =
  'Elaia: a coder is working in these files right now. Do not change any file in this turn; ' +
  'the edit tools are blocked until it finishes.';

// This turn's live lines: the caller's, and the read-only note while a coder owns the files.
export function liveTextOf(turn: Pick<ClaudeReply, 'liveText' | 'readOnly'>): string {
  return [turn.liveText, turn.readOnly ? READ_ONLY_NOTE : null].filter(Boolean).join('\n\n');
}
