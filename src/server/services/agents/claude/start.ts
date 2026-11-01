import type { AgentRunner, AgentEvent } from '../types';
import { failed } from '../types';
import { eventsOf, readLine } from './readLine';
import { contextUsed, contextWindow, tokensSoFar } from './contextUsed';
import { blockedOnPurpose } from './rules/blocked';
import { agentsOf } from './helpers';
import { imageInput, type ClaudeImage } from './photos';
import { EDIT_TOOLS, SETTINGS } from './settings';
export { liveTextOf } from './liveText';

export interface ClaudeReply {
  bin: string;
  // Null starts a new session. Sessions belong to one folder; they do not resume elsewhere.
  sessionId: string | null;
  permissionMode: string;
  allowedTools: string[];
  // Edits are blocked: a background coder owns the files, or it is Inspect's own turn.
  readOnly: boolean;
  // Tell the agent a coder works in these files (the read-only note). Left out: when read-only.
  coderNote?: boolean;
  // A Build turn's pause file (Inspect's Pause): while it exists, each tool call waits.
  pauseFile?: string;
  // Resume as a copy: a new session that knows the old one; the old one stays as it was.
  fork?: boolean;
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
export const WINDOW_ONLY_TOOLS = ['AskUserQuestion'] as const;

export function claudeArgs(turn: ClaudeReply): string[] {
  // The coder's own words come too, on lines with its parent id: Inspect reads them.
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--forward-subagent-text'];
  args.push('--settings', SETTINGS);
  if (turn.images && turn.images.length > 0) args.push('--input-format', 'stream-json');
  args.push('--permission-mode', turn.permissionMode);
  if (turn.sessionId) args.push('--resume', turn.sessionId);
  if (turn.sessionId && turn.fork) args.push('--fork-session');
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

// Claude's usual context size, when a result line does not say.
const DEFAULT_WINDOW = 200_000;
// A Build's coder waits for the tool's review in one long command. Claude's own cap is 10 min.
const BASH_MAX_MS = String(30 * 60_000);

// A tool result that is a permission refusal, not a real error.
const REFUSED = /requires approval|requested permissions|haven't granted/;

// What this turn tells the hooks (read-only, pause, live lines).
const turnEnv = (turn: ClaudeReply) => ({
  ELAIA_READ_ONLY: turn.readOnly ? '1' : '0',
  BASH_MAX_TIMEOUT_MS: BASH_MAX_MS,
  ELAIA_PAUSE_FILE: turn.pauseFile ?? '',
  ELAIA_LIVE_FILE: turn.liveFile ?? '',
});

export function claudeRunner(turn: ClaudeReply): AgentRunner {
  let sawResult = false;
  let used = 0;
  // Did a tool work after the last refusal? Then the agent was not stuck.
  let lastRefused = -1;
  let lastWorked = -1;
  let results = 0;
  const running = new Set<string>();
  const calls = new Map<string, Record<string, unknown>>();
  // An edit the read-only hook blocked is on purpose: an Allow button could not undo it.
  const onPurpose = [...(turn.denyRules ?? []), ...(turn.readOnly ? EDIT_TOOLS : [])];
  return {
    command: turn.bin,
    args: claudeArgs(turn),
    env: turnEnv(turn),
    input:
      turn.images && turn.images.length > 0 ? imageInput(turn.prompt, turn.images) : turn.prompt,
    parseLine(raw: string): AgentEvent[] {
      const line = readLine(raw);
      if (!line) return [];
      used = contextUsed(line) ?? used;
      const window = contextWindow(line) ?? DEFAULT_WINDOW;
      const spent = tokensSoFar(line, calls);
      const live = [...agentsOf(line, running), ...(spent ? [spent] : [])];
      const events = eventsOf(line).map((e): AgentEvent => {
        if (e.kind === 'tool-result') {
          results += 1;
          if (e.isError && REFUSED.test(e.text)) lastRefused = results;
          else if (!e.isError) lastWorked = results;
        }
        if (e.kind !== 'done') return e;
        sawResult = true;
        const denied = e.denied.filter((d) => !blockedOnPurpose(d, onPurpose));
        // Not stuck: a tool worked after the main agent's last refusal, or only a subagent was
        // refused (the main agent never was) and went on. No tool results at all: unknown, so ask.
        const around = results > 0 && (lastRefused < 0 || lastWorked > lastRefused);
        const done = around ? { ...e, denied: [], workedAround: denied } : { ...e, denied };
        return used > 0 ? { ...done, context: { used, window } } : done;
      });
      return [...live, ...events];
    },
    finish(exitCode, stderr) {
      return sawResult ? [] : [failed(exitCode, stderr, 'claude')];
    },
  };
}
