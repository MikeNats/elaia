import { z } from 'zod';
import type { ReplyStart } from '../features/tickets/plan/start';
import type { Replies } from '@/server/services/agents/run';
import type { ChatAttention } from '../features/projects/newDots';
import type { ChatTokens, LiveAgent, Photo, ProjectState, ChatRef, ToWebview } from '@/shared';
import type { Store } from '@/server/store/saved';
import { PluginEntrySchema } from '@/server/services/tools/plugin';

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

// What one turn may do that a chat's rules block: commit (Commit all now).
export interface ReplyRights {
  commitNow?: boolean;
  // A turn with its own words that still takes what you type, as your own turns do (Build).
  takesWords?: boolean;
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

export interface AppState {
  deps: AppDeps;
  projects: Map<string, ProjectState>;
  turns: Replies;
  // One refresh per project at a time; a request during a refresh runs once more after it.
  refreshing: Map<string, Promise<void>>;
  again: Set<string>;
  // Epic tickets being created or tickets being started right now, so a second refresh or
  // click does not start them twice.
  starting: Set<string>;
  // Ticket chats whose pressed step still runs (Create the PR, Merge it, Close, Cancel), by thread
  // key: no card comes for them until it ends.
  pressing: Set<string>;
  // Ticket chats whose Close or Cancel runs now, by thread key: no agent starts there.
  ending: Map<string, 'close' | 'cancel'>;
  // Plans Elaia started on its own (an epic approved as a whole), by ticket and plan time,
  // so a start that failed is not tried again on every refresh.
  autoStarted: Set<string>;
  // Chats waiting to be written into the repo, by thread key.
  keeping: Map<string, { timer: NodeJS.Timeout; ref: ChatRef }>;
  // Turns asked for while a chat was busy, by thread key; they go next, in order.
  queued: Map<string, QueuedReply[]>;
  // Chats whose turn has begun but whose agent may not run yet (it waits for the plugin), by thread
  // key. They count as busy, so a second message waits its turn.
  startingTurns: Set<string>;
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
  // What each ticket's coder said lately, by thread key: where to read on, and if it still worked
  // at the last look. Kept in memory: a reload reads the log again.
  coderLines: Map<string, { lines: string[]; next: number; working: boolean }>;
  lookingAtCoders: boolean;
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
}
