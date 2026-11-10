import { z } from 'zod';
import type { ChatAgent } from '@/server/services/agents/chatAgent';
import type { AgentName } from '@/server/services/agents/start/findAgents';
import type { CopilotChoices } from '@/server/services/agents/acp/start/copilotChoices';
import { createChatAgent } from '@/server/services/agents/pickAgent';
import type { ChatAttention } from '@/server/features/chats/output/dots';
import {
  type ChatButtons,
  type ChatTokens,
  type LiveAgent,
  type Photo,
  type ProjectState,
  type ChatRef,
  type ToClient,
  type Ticket,
  MAIN_CHAT,
} from '@/shared';
import type { Store } from '@/server/store/saved';
import { PluginEntrySchema } from '@/server/services/workflow/pluginWorkflow';

// Checked when Elaia starts: a wrong setting stops it there, not on some later click.
export const SettingsSchema = z.object({
  // Workflow tool plugins from your User settings. An entry with the id of a plugin saved on this
  // machine changes that one.
  plugins: z.array(PluginEntrySchema).default([]),
  // The workflow tool to try last: its plugin command, and how you install it when this machine
  // does not have that command (Elaia only shows it). Your User value, or Elaia's default.
  defaultWorkflow: z.object({ plugin: z.string().min(1), install: z.string() }).optional(),
  claudePath: z.string().min(1),
  allowedTools: z.array(z.string()),
  // Which agent answers the chats. Missing: Claude. Copilot runs through ACP (agents/acp).
  chatAgent: z.enum(['claude', 'copilot']).optional(),
  copilotPath: z.string().min(1).optional(),
  // Saves each chat's full log in the repo's .elaia/debug/, for a later review.
  debugMode: z.boolean().optional(),
});
export type Settings = z.infer<typeof SettingsSchema>;

// What adding Elaia's commit-msg hook found: done, another hook there (its file), or no repo.
export type HookResult = { kind: 'ours' } | { kind: 'foreign'; file: string } | { kind: 'none' };

// Everything the app needs from outside. The VS Code host fills it; tests fill it with fakes.
export interface AppDeps {
  store: Store;
  settings(): Settings;
  post(message: ToClient): void;
  // A VS Code notification for things that need you.
  notify(text: string, ref: ChatRef): void;
  now(): string;
  // Adds the git hook that removes AI co-author lines to a project's repo. None: no hook.
  gitHook?(project: string): Promise<HookResult>;
  // The agents this machine has. None given: Claude, as before.
  agents?(): AgentName[];
  // Copilot's own model and effort lists. None given: no lists.
  copilotChoices?(): CopilotChoices;
  // Is that agent logged in? None given: every agent counts as logged in.
  loggedIn?(agent: AgentName): Promise<boolean>;
  // More paths no agent may write: Elaia's own code and VS Code's settings. None: no more.
  lockAlso?: string[];
}

// What one turn may do that a chat's rules block: commit (Commit all now).
export interface ReplyRights {
  commitNow?: boolean;
  // A turn with its own words that still takes what you type, as your own turns do (Build).
  takesWords?: boolean;
  // The push turn (Create the PR): it runs on the tool's push model.
  push?: boolean;
}

// A turn waiting for a busy chat. `text` is your line (empty for a turn Elaia starts itself);
// `prompt`, when set, is what the agent gets.
export interface QueuedReply extends ReplyRights {
  ref: ChatRef;
  text: string;
  prompt: string | null;
  // Photos you sent with it: they wait with it.
  photos?: Photo[];
}

// When a main-chat turn started, and your words it answered (with any typed in while it ran).
export interface ReplyStart {
  since: string;
  text: string;
  // The chat that made the ticket, when it is not the main chat.
  from?: string;
}

// Calls from a lower feature up to a higher one. app.ts sets them, so no feature imports one
// above it (the order: setup, chats, tickets, epics, settings, projects).
export interface Hooks {
  // projects/refresh.ts: read the project from its tool again.
  refresh(project: string): Promise<void>;
  // tickets/plan/planTicket.ts: after a chat turn, pick up what the agent changed.
  afterReply(ref: ChatRef, turn: ReplyStart): Promise<void>;
  // tickets/plan/planTicket.ts: your first words in a ticket's chat that was never planned plan it.
  planOnFirstLine(ref: ChatRef, text: string): boolean;
  // tickets/ticketButtons.ts: "push" or "close" typed alone in a ticket's chat.
  typedStep(ref: ChatRef, word: 'push' | 'close', text: string): Promise<void>;
}

const notWired = (): never => {
  throw new Error('Elaia is not started yet.');
};
const NOT_WIRED: Hooks = {
  refresh: notWired,
  afterReply: notWired,
  planOnFirstLine: notWired,
  typedStep: notWired,
};

export interface AppState {
  deps: AppDeps;
  // Set by app.ts: see Hooks.
  hooks: Hooks;
  projects: Map<string, ProjectState>;
  turns: ChatAgent;
  // One refresh per project at a time; a request during a refresh runs once more after it.
  refreshing: Map<string, Promise<void>>;
  again: Set<string>;
  // Epic tickets being created, and pressed steps (Build, Create the PR) until their turn runs or
  // waits in line, so a second refresh or click does not start them twice.
  starting: Set<string>;
  // Ticket chats whose Close or Cancel runs now, by thread key: no agent starts there.
  ending: Map<string, 'close' | 'cancel'>;
  // Plans Elaia started on its own (an epic approved as a whole), by ticket and plan time,
  // so a start that failed is not tried again on every refresh.
  autoStarted: Set<string>;
  // What each chat's right column shows, by project and thread: worked out on each refresh.
  buttons: Map<string, Record<string, ChatButtons>>;
  // Chats waiting to be written into the repo, by thread key.
  keeping: Map<string, { timer: NodeJS.Timeout; ref: ChatRef }>;
  // Turns asked for while a chat was busy, by thread key; they go next, in order.
  queued: Map<string, QueuedReply[]>;
  // Chats whose turn has begun but whose agent may not run yet (it waits for the plugin), by thread
  // key. They count as busy, so a second message waits its turn.
  startingTurns: Set<string>;
  // Chats whose turn runs now, from before its agent starts until it ended, by thread key. The
  // refresh after the turn is not in it, so that one may wake the chat about a stop.
  runningTurns: Set<string>;
  // Starting turns whose Stop you pressed, by thread key: their agent never starts, and they
  // no longer show busy.
  stopPressed: Set<string>;
  // A main-chat turn whose new tickets could not be read yet, by project: handed off later.
  pendingHandOffs: Map<string, ReplyStart>;
  // VS Code is closing: no turn starts any more.
  disposed: boolean;
  // Plugin handshakes whose end refreshes the projects that use them, each heard once.
  heard: WeakSet<Promise<unknown>>;
  // Projects with no saved tool whose plugin can start, by project: its id. Not saved: the repo is
  // not set up with it yet, but the chat can do that.
  offeredTools: Map<string, string>;
  // Claude's slash commands by project (also saved, for the / menu after a reload), and the real
  // model name by thread key, from the newest init line.
  slashCommands: Map<string, string[]>;
  // Projects whose / list Elaia is asking Claude for now.
  learningCommands: Set<string>;
  modelNames: Map<string, string>;
  // Agents each chat has running now, by thread key (and the timer that shows their steps).
  live: Map<string, Map<string, LiveAgent>>;
  // What each ticket's coder said last, by thread key: where to read on, and if it still worked
  // at the last look. Kept in memory: a reload reads the log again.
  coderNow: Map<string, { line: string | null; next: number; working: boolean }>;
  lookingAtCoders: boolean;
  // Tokens each running turn used so far, by thread key. Gone when the turn ends.
  liveTokens: Map<string, { ref: ChatRef; tokens: Omit<ChatTokens, 'costUsd'> }>;
  liveTimer: NodeJS.Timeout | null;
  // Dots for the tree, by thread key; and the thread on screen, scrolled to the bottom.
  attention: Map<string, ChatAttention>;
  viewing: string | null;
  // Agents found but not logged in, at the last check (start, or Check again).
  loggedOut: Set<AgentName>;
}

// The ticket of a ticket chat, as the last refresh read it. Null: no such open ticket.
export function ticketOf(app: AppState, ref: ChatRef): Ticket | null {
  if (ref.thread === MAIN_CHAT) return null;
  return app.projects.get(ref.project)?.tickets.find((t) => t.id === ref.thread) ?? null;
}

// Everything Elaia keeps in memory while it runs.
export function newState(deps: AppDeps): AppState {
  return {
    deps,
    hooks: NOT_WIRED,
    projects: new Map(),
    turns: createChatAgent(),
    refreshing: new Map(),
    again: new Set(),
    starting: new Set(),
    ending: new Map(),
    autoStarted: new Set(),
    buttons: new Map(),
    keeping: new Map(),
    attention: new Map(),
    live: new Map(),
    coderNow: new Map(),
    lookingAtCoders: false,
    slashCommands: new Map(),
    learningCommands: new Set(),
    modelNames: new Map(),
    liveTokens: new Map(),
    queued: new Map(),
    startingTurns: new Set(),
    runningTurns: new Set(),
    stopPressed: new Set(),
    pendingHandOffs: new Map(),
    disposed: false,
    heard: new WeakSet(),
    offeredTools: new Map(),
    liveTimer: null,
    viewing: null,
    loggedOut: new Set(),
  };
}
