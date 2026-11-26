import type { ChatTools } from '../workflow/pluginShapes';
import type { LockRules } from '@/server/services/agents/guardrails/tools/lock';
import type { ChatLine, ChatRef, ChatTokens, LimitWindow, Photo } from '@/shared';
import type { Store } from '@/server/store/saved';

export type AgentEvent =
  | { kind: 'session'; sessionId: string }
  // The turn's first line: the real model in use and the slash commands it knows.
  | { kind: 'init'; model: string | null; slashCommands: string[] }
  | { kind: 'text'; text: string }
  // A few words of a text the agent is still typing; its whole text line comes after them.
  | { kind: 'words'; text: string; turn?: string }
  | { kind: 'tool'; name: string; summary: string }
  | { kind: 'tool-result'; isError: boolean; text: string }
  | {
      kind: 'done';
      sessionId: string | null;
      isError: boolean;
      tokens: ChatTokens | null;
      error: string | null;
    }
  // The turn's tokens so far, before it ends and reports the real total.
  | { kind: 'tokens'; tokens: Omit<ChatTokens, 'costUsd'> }
  // The agent squeezed its own context to go on (Claude's auto-compact).
  | { kind: 'compacted' }
  // The provider said how much of your plan's limits is used (Claude: rate_limit_event).
  | { kind: 'limits'; provider: string; windows: LimitWindow[] }
  // Agents the chat started, live: one began, did a step, ended. A background one outlives its
  // turn; its start comes again once Claude says so.
  | { kind: 'agent-start'; id: string; about: string; background?: boolean }
  | { kind: 'agent-step'; id: string; doing: string }
  | { kind: 'agent-end'; id: string };

// How to start one agent turn, and how to read what it prints.
export interface AgentRunner {
  command: string;
  args: string[];
  // Added to the turn's environment. Lets one turn differ without changing its arguments.
  env?: Record<string, string>;
  // Sent on stdin. Never an argument: some flags take a list and would swallow it.
  input: string;
  parseLine(line: string): AgentEvent[];
  finish(exitCode: number | null, stderr: string): AgentEvent[];
}

export function failed(exitCode: number | null, stderr: string, who: string): AgentEvent {
  const tail = stderr.trim().slice(-500);
  const error = `${who} exited with code ${exitCode ?? 'none'}${tail ? `: ${tail}` : ''}`;
  return { kind: 'done', sessionId: null, isError: true, tokens: null, error };
}

export interface ChatDeps {
  store: Store;
  now(): string;
  // Where a turn's lines go: the thread, and the screen.
  addLines(ref: ChatRef, entries: ChatLine[]): void;
  // Agents the chat started began, did a step, or ended; or the agent said its model and commands.
  agents?(ref: ChatRef, event: AgentEvent): void;
  // The chat's claude went or started again: its background agents went with it.
  agentsGone?(ref: ChatRef): void;
}

export interface ReplyRequest {
  ref: ChatRef;
  folder: string;
  // What you typed, shown in the thread. Empty for a turn Elaia starts itself.
  text: string;
  // What the agent receives: your text, maybe with context in front.
  prompt: string;
  agent: AgentChoice;
  // Photos you sent with this message, saved in the store.
  photos?: Photo[];
  // A turn that takes your words: the chat's rules when it began.
  // Words you type while it runs go straight in while those still hold (see `Reply.steer`).
  plainRules?: string;
}

export interface ReplyResult {
  // The saved session was gone. It is dropped; the caller may retry with context.
  resumeFailed: boolean;
  // Words you typed that went into this turn while it ran.
  steered?: string[];
}

// Words you typed while a turn runs, and the chat's rules now.
export interface TypedWords {
  text: string;
  photos: Photo[];
  rules: string;
}

// Which agent answers a chat turn, and with what limits. Claude reads every field; ACP reads
// `bin`, `readOnly`, `denyRules`, `noCommit`, `extraSystemPrompt`, `liveText` and `addDirs`.
export interface AgentChoice {
  kind?: 'claude' | 'acp';
  bin: string;
  // What the agent and all it starts may never write. None: it starts with no lock.
  lock?: LockRules;
  permissionMode: string;
  allowedTools: string[];
  readOnly: boolean;
  // Rules that hold in every turn of the chat.
  denyRules?: string[];
  // This turn may not commit.
  noCommit?: boolean;
  extraSystemPrompt?: string;
  // Changes from turn to turn (stage, buttons on screen): sent with each message.
  liveText?: string;
  addDirs?: string[];
  tools?: string[];
  model?: string;
  effort?: string;
  // Debug mode: save the chat's full log, and the agent's thinking in short.
  debug?: boolean;
  // MCP servers and hooks the workflow tool gives this chat. Claude only.
  chatTools?: ChatTools | null;
}

// What Elaia's chats need from the program that answers them. Each adapter fills it: Claude
// (agents/claude), and ACP for Copilot and the others (agents/acp).
export interface ChatAgent {
  isBusy(ref: ChatRef): boolean;
  busyKeys(): string[];
  run(deps: ChatDeps, req: ReplyRequest): Promise<ReplyResult>;
  stop(ref: ChatRef): boolean;
  stopAll(): void;
  // Words you typed go into the running turn. False: this agent cannot take them now.
  steer(ref: ChatRef, words: TypedWords): boolean;
  close(ref: ChatRef): Promise<void>;
  closeProject(project: string): Promise<void>;
  closeAll(): Promise<void>;
}
