import type { AgentRunner, AgentEvent } from '../types';
import { failed } from '../types';
import { eventsOf, readLine } from './readLine';
import { tokensSoFar } from './tokensSoFar';
import { agentsOf } from './helpers';
import { userLine, type ClaudeImage } from './photos';
import { SETTINGS } from './settings';
export { liveTextOf } from './liveText';
export { userLine } from './photos';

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
}

// Tools that need Claude Code's own window. In a chat panel they can only fail, again and again.
const WINDOW_ONLY_TOOLS = ['AskUserQuestion'] as const;

export function claudeArgs(turn: ClaudeReply): string[] {
  // The coder's own words come too, on lines with its parent id: the chat skips them.
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--forward-subagent-text'];
  args.push('--settings', SETTINGS);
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
  return args;
}

// A tool's command may run long in a chat turn (its checks, say). Claude's own cap is 10 min.
const BASH_MAX_MS = String(30 * 60_000);

// What this turn tells the hooks (read-only, pause, live lines).
const turnEnv = (turn: ClaudeReply) => ({
  ELAIA_READ_ONLY: turn.readOnly ? '1' : '0',
  BASH_MAX_TIMEOUT_MS: BASH_MAX_MS,
  ELAIA_LIVE_FILE: turn.liveFile ?? '',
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
