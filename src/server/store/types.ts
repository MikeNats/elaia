import { z } from 'zod';
import type { LiveCode } from '@/server/features/inspect/code';
import type { ReplyStart } from '../features/tickets/plan/start';
import type { Replies } from '@/server/services/agents/run';
import type { ChatAttention } from '../features/projects/newDots';
import type { ChatTokens, LiveAgent, Photo, ProjectState, ChatRef, ToWebview } from '@/shared';
import type { Store } from '@/server/store/saved';
import { PluginEntrySchema } from '@/server/services/tools/plugin';

export const AGENT_KINDS = ['claude', 'command'] as const;
export type AgentKind = (typeof AGENT_KINDS)[number];
export const PLATFORMS = ['claude', 'cursor', 'gemini', 'kimi', 'opencode', 'github'] as const;
export const PERMISSION_MODES = ['default', 'acceptEdits', 'plan'] as const;

// Checked when Elaia starts: a wrong setting stops it there, not on some later click.
export const SettingsSchema = z.object({
  // Workflow tool plugins from your User settings. Plugins you give Elaia in a chat are saved
  // on this machine; an entry here with the same id changes that one.
  plugins: z.array(PluginEntrySchema).default([]),
  // What "Use the default workflow" uses: its plugin command, and how to install it when this
  // machine does not have that command. Your User value, or Elaia's default.
  defaultWorkflow: z.object({ plugin: z.string().min(1), install: z.string() }).optional(),
  platform: z.enum(PLATFORMS),
  agent: z.enum(AGENT_KINDS),
  claudePath: z.string().min(1),
  agentCommand: z.string(),
  permissionMode: z.enum(PERMISSION_MODES),
  allowedTools: z.array(z.string()),
  // When a chat's agent is this % full, a fresh agent takes over with a handoff note. 0 = never.
  handoffAt: z.number().min(0).max(95).optional(),
  // ask: a card for commands outside your allow list. auto: run them, risky ones blocked.
  permissions: z.enum(['ask', 'auto']).optional(),
  // The Trust card before a repo's own commands run. Off by default (package.json); only an
  // explicit false skips it, so settings built by hand in a test keep it on.
  trust: z.boolean().optional(),
});
export type Settings = z.infer<typeof SettingsSchema>;

// What adding Elaia's commit-msg hook found: done, another hook there (its file), or no repo.
export type HookResult = { kind: 'ours' } | { kind: 'foreign'; file: string } | { kind: 'none' };

// Everything the app needs from outside. The VS Code host fills it; tests fill it with fakes.
export interface AppDeps {
  store: Store;
  settings(): Settings;
  post(message: ToWebview): void;
  // A VS Code notification for things that need you.
  notify(text: string, ref: ChatRef): void;
  // True in the one VS Code window that keeps the threads. Other windows only show state.
  isLeader(): boolean;
  now(): string;
  // Adds the git hook that removes AI co-author lines to a project's repo. None: no hook.
  gitHook?(project: string): Promise<HookResult>;
}

// What one turn may do that a chat's rules block: push (the Push button), commit (Commit all now).
export interface ReplyRights {
  push?: boolean;
  commitNow?: boolean;
  // Only the turn your Build press starts: it may run the tool's build steps, and commit.
  build?: boolean;
  // Inspect's own turns: they only read, whatever this chat may do.
  readOnly?: boolean;
}

// A turn waiting for a busy chat. `text` is your line (empty for a turn Elaia starts itself);
// `prompt`, when set, is what the agent gets.
export interface QueuedReply extends ReplyRights {
  ref: ChatRef;
  text: string;
  prompt: string | null;
  // Photos you sent with it: they wait with it.
  photos?: Photo[];
  // Setup's agent step this turn runs: it counts as ran when this turn ends, not another.
  setupStep?: string;
}

export interface AppState {
  deps: AppDeps;
  projects: Map<string, ProjectState>;
  turns: Replies;
  // One refresh per project at a time; a request during a refresh runs once more after it.
  refreshing: Map<string, Promise<void>>;
  again: Set<string>;
  // Projects whose setup ended this run (done, or you skipped): not asked again until a restart.
  setupAnswered: Set<string>;
  // Projects where you already said yes to setting up (you took the default workflow).
  setupGo: Set<string>;
  // Your setup answers by project, then by the tool's step id. A project here is setting up.
  setupAnswers: Map<string, Record<string, string>>;
  // The tool's agent step the main chat is running now, by project: answered when it ends.
  setupAgent: Map<string, string>;
  // Epic tickets being created or tickets being started right now, so a second refresh or
  // click does not start them twice.
  starting: Set<string>;
  // Chats whose Build turn is running now, by thread key: Close waits, no Build card comes.
  building: Set<string>;
  // Ticket chats whose pressed step still runs (Create the PR, Merge it, Close, Cancel, an
  // answer to the tool), by thread key: no card comes for them until it ends.
  pressing: Set<string>;
  // Ticket chats whose Close or Cancel runs now, by thread key: no agent starts there.
  ending: Map<string, 'close' | 'cancel'>;
  // Ticket chats seen for the first time whose cards from before notebooks have not gone yet,
  // by thread key: they go once nothing runs there.
  oldCardsLeft: Set<string>;
  // Plans Elaia started on its own (an epic approved as a whole), by ticket and plan time,
  // so a start that failed is not tried again on every refresh.
  autoStarted: Set<string>;
  // Chats waiting to be written into the repo, by thread key.
  keeping: Map<string, { timer: NodeJS.Timeout; ref: ChatRef }>;
  // Turns asked for while a chat was busy, by thread key; they go next, in order.
  queued: Map<string, QueuedReply[]>;
  // Chats whose turn has begun but whose agent may not run yet (it waits for trust and the
  // plugin), by thread key. They count as busy, so a second message waits its turn.
  startingTurns: Set<string>;
  // Starting turns whose Stop you pressed, by thread key: their agent never starts, and they
  // no longer show busy.
  stopPressed: Set<string>;
  // Turns that waited for your Trust, by project. They run once you press it; a reload drops them.
  heldForTrust: Map<string, QueuedReply[]>;
  // A main-chat turn whose new tickets could not be read yet, by project: handed off later.
  pendingHandOffs: Map<string, ReplyStart>;
  // Chats with a Trust card, by project, besides the main chat: Trust closes them all.
  trustChats: Map<string, Set<string>>;
  // Projects whose trust card you answered Not now: refresh does not show it again.
  trustDeclined: Set<string>;
  // VS Code is closing: no turn starts any more.
  disposed: boolean;
  // Plugin handshakes whose end refreshes the projects that use them, each heard once.
  heard: WeakSet<Promise<unknown>>;
  // A plugin command you typed, by project: it runs only when you press Run it on its card.
  typedLines: Map<string, { id: string; text: string }>;
  // Claude's slash commands by project (also saved, for the / menu after a reload), and the real
  // model name by thread key, from the newest init line.
  slashCommands: Map<string, string[]>;
  // Projects whose / list Elaia is asking Claude for now.
  learningCommands: Set<string>;
  modelNames: Map<string, string>;
  // Agents each chat has running now, by thread key (and the timer that shows their steps).
  live: Map<string, Map<string, LiveAgent>>;
  // Tokens each running turn used so far, by thread key. Gone when the turn ends.
  liveTokens: Map<string, { ref: ChatRef; tokens: Omit<ChatTokens, 'costUsd'> }>;
  liveTimer: NodeJS.Timeout | null;
  // Dots for the tree, by thread key; and the thread on screen, scrolled to the bottom.
  attention: Map<string, ChatAttention>;
  viewing: string | null;
  // Lines of each thread file this window has seen (read at start or written itself), by thread
  // key. A file with more lines than this was changed by another window.
  known: Map<string, number>;
  // Threads this window's panels have opened, by thread key. A change elsewhere posts them again.
  opened: Set<string>;
  // Chats whose full agent is writing its handoff note. A new message waits for it.
  handingOver: Map<string, Promise<void>>;
  // The ask for your plan's usage: running now, whether the last one you clicked for failed, and
  // when the last one started (ms), report or not.
  limitsAsk: { running: boolean; failed: boolean; lastAt: number | null };
  // Inspect, by thread key: each ticket's folder watch and live code, the looks and notes running
  // now, and those asked for again while one ran.
  inspect: {
    watching: Map<string, () => void>;
    live: Map<string, LiveCode & { shown: string }>;
    looking: Set<string>;
    lookAgain: Set<string>;
    writing: Set<string>;
    noteAgain: Set<string>;
    // Inspect's own turns (notes, answers) go one after another, never mixed.
    turns: Map<string, Promise<unknown>>;
    // Inspect's own turns running now, by thread key. Inspect off, Close and VS Code closing
    // stop them.
    running: Map<string, Set<() => void>>;
  };
}
