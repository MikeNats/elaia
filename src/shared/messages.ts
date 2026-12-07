import { z } from 'zod';
import { ImageSchema, MAX_PHOTOS } from '@/shared/guardrails/input/photoLimits';
import { isSafeName, isChatName, type ChatLine, type ChatRef, type LineAction } from './chat';
import type { Ticket, ChatTokens, TokenRow, ProviderLimits } from './ticket';
import type { Setting } from './settings';

// May a chat's agent commit? No commit: only the Commit all now turn may.
export const COMMIT_CHOICES = ['commit', 'no-commit'] as const;
export type CommitChoice = (typeof COMMIT_CHOICES)[number];

// Webview → host. Requests are strict: an unknown field is a bug, not a no-op.
// Names become paths and tool arguments: only safe ones get through.
const name = z.string().refine(isSafeName, 'not a safe name');
const ref = { project: z.string(), thread: z.string().refine(isChatName, 'not a thread name') };
// The Terminal bar: which window Elaia is in, and the project a new terminal starts in.
const terminal = { ownWindow: z.boolean(), project: z.string().optional() };

export const ToServerSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('ready') }),
  z.strictObject({ type: z.literal('add-project') }),
  z.strictObject({ type: z.literal('remove-project'), project: z.string() }),
  z.strictObject({ type: z.literal('new-chat'), project: z.string() }),
  z.strictObject({ type: z.literal('delete-chat'), ...ref }),
  z.strictObject({ type: z.literal('open-thread'), ...ref }),
  // Switch the panel to another thread (a button that says "Open epic chat").
  z.strictObject({ type: z.literal('show-thread'), ...ref }),
  z.strictObject({ type: z.literal('set-model'), ...ref, model: z.string().min(1) }),
  z.strictObject({ type: z.literal('set-effort'), ...ref, effort: z.string().min(1) }),
  z.strictObject({ type: z.literal('set-commit'), ...ref, commit: z.enum(COMMIT_CHOICES) }),
  // One turn that commits all the work, in a chat with No commit.
  z.strictObject({ type: z.literal('commit-now'), ...ref }),
  // Your own name for a chat from +.
  z.strictObject({ type: z.literal('rename-chat'), ...ref, title: z.string().max(200) }),
  // 🎤: start or stop listening for this chat's box, or fetch the speech model once.
  z.strictObject({ type: z.literal('voice-start'), ...ref }),
  z.strictObject({ type: z.literal('voice-stop'), ...ref }),
  z.strictObject({ type: z.literal('voice-model'), ...ref }),
  // This thread is on screen; atBottom = you have scrolled to its last message.
  z.strictObject({ type: z.literal('viewing'), ...ref, atBottom: z.boolean() }),
  // Words, photos, or both.
  z
    .strictObject({
      type: z.literal('send'),
      ...ref,
      text: z.string(),
      images: z.array(ImageSchema).max(MAX_PHOTOS).optional(),
    })
    .refine((m) => m.text.length > 0 || (m.images ?? []).length > 0, 'no words and no photos'),
  z.strictObject({ type: z.literal('stop'), ...ref }),
  z.strictObject({ type: z.literal('clear-chat'), ...ref }),
  z.strictObject({ type: z.literal('push'), project: z.string(), ticket: name }),
  z.strictObject({
    type: z.literal('close-ticket'),
    project: z.string(),
    ticket: name,
    // The rules its agents learned: keep all, or none. Only with rules to decide.
    keep: z.enum(['all', 'none']).optional(),
  }),
  z.strictObject({ type: z.literal('cancel-ticket'), project: z.string(), ticket: name }),
  z.strictObject({ type: z.literal('start-ticket'), project: z.string(), ticket: name }),
  // One turn in the ticket's chat that draws its plan as a picture.
  z.strictObject({ type: z.literal('draw-plan'), project: z.string(), ticket: name }),
  // Open the ticket's running app: only an http or https address.
  z.strictObject({ type: z.literal('open-app'), url: z.string().regex(/^https?:\/\/\S+$/) }),
  z.strictObject({ type: z.literal('open-file'), project: z.string(), path: z.string().max(500) }),
  z.strictObject({ type: z.literal('cut-epic'), project: z.string(), slug: name }),
  z.strictObject({
    type: z.literal('approve-epic'),
    project: z.string(),
    epic: name,
    approval: z.enum(['epic', 'ticket']),
    // The plan the button stood for: a changed plan is not approved by an old press.
    plan: z.string(),
  }),
  z.strictObject({
    type: z.literal('drop-files'),
    project: z.string(),
    files: z.array(z.strictObject({ name: z.string().min(1), data: z.string() })).max(20),
  }),
  // Open a ticket's worktree in a new window. The host looks the folder up: no path comes in.
  z.strictObject({ type: z.literal('open-folder'), project: z.string(), ticket: name }),
  z.strictObject({ type: z.literal('open-diff'), project: z.string(), ticket: name }),
  // The Terminal bar at the bottom of the Elaia tab.
  z.strictObject({ type: z.literal('toggle-terminal'), ...terminal }),
  // Who answers the chats, saved in your User settings.
  z.strictObject({ type: z.literal('pick-agent'), agent: z.enum(['claude', 'copilot']) }),
  // Check again: are the agents logged in now?
  z.strictObject({ type: z.literal('check-login') }),
  // Your change on the Settings page. The tool checks the value.
  z.strictObject({
    type: z.literal('set-setting'),
    project: z.string(),
    key: z.string().min(1).max(100),
    value: z.string().max(2000),
  }),
  // VS Code's own settings, for Elaia's settings.
  z.strictObject({ type: z.literal('open-elaia-settings') }),
  // The Debug mode switch: saved in your User settings.
  z.strictObject({ type: z.literal('set-debug-mode'), on: z.boolean() }),
  // Your press on a chat's ask: change the setting, or keep it.
  z.strictObject({
    type: z.literal('answer-ask'),
    ...ref,
    change: z.boolean(),
    ask: z.string().max(64),
  }),
]);
export type ToServer = z.infer<typeof ToServerSchema>;

export type VoiceState = 'idle' | 'listening' | 'working' | 'needs-model' | 'downloading';

// Host → webview.
export type ToClient =
  | { type: 'snapshot'; snapshot: ScreenState }
  | { type: 'thread'; ref: ChatRef; entries: ChatLine[] }
  | { type: 'entries'; ref: ChatRef; entries: ChatLine[] }
  // Open this thread now, e.g. the ticket you just created.
  | { type: 'focus'; ref: ChatRef }
  // The Elaia tab is in its own window: it shows its own tree (the sidebar cannot come along).
  | { type: 'own-window'; on: boolean }
  | { type: 'error'; text: string }
  // A ticket was closed or cancelled: a page showing its chat goes back to the project chat.
  | { type: 'closed'; ref: ChatRef }
  // 🎤 for a chat's box: what it does now, the words it heard, or what to do first.
  | { type: 'voice'; ref: ChatRef; state: VoiceState; text?: string; says?: string }
  // The words the agent is typing now in a chat; null once its whole text line came.
  | { type: 'typing'; ref: ChatRef; typing: Typing | null };

// An epic and how far each of its tickets is, for the tree.
export interface EpicView {
  slug: string;
  title: string;
  status: string;
  tickets: {
    key: string;
    title: string;
    ticketId: string | null;
    state: string;
    // The keys of the tickets this one waits for.
    dependsOn?: string[];
  }[];
}

export interface ProjectState {
  path: string;
  name: string;
  tickets: Ticket[];
  // Token use of the tool's own runs, one row per ticket.
  tokens: TokenRow[];
  // Token use of Elaia's chat turns, by thread name.
  chatTokens: Record<string, ChatTokens>;
  epics: EpicView[];
  error: string | null;
  // The workflow tool's own steps, with plain labels. Empty: it gives none.
  stages?: {
    id: string;
    label: string;
    shows?: 'commits' | 'checks' | 'review';
    // Drawn only for a ticket at this step, or one that used it.
    optional?: boolean;
  }[];
  // The chats you opened with +, oldest first.
  chats?: { thread: string; title: string }[];
  // The tool asks no questions and waits for no approval: tickets and epics build by themselves.
  onTheLoop?: boolean;
  // Every setting the workflow tool lets a person change, as it says now.
  settings?: Setting[];
}

// A dot in the tree: a question waits for your answer, or there is something new.
export type Attention = 'waiting' | 'new';

export interface ScreenState {
  projects: ProjectState[];
  // What each ticket's coder said last, by thread key.
  coderNow?: Record<string, string>;
  // By thread key. Threads with nothing to say are left out.
  attention?: Record<string, Attention>;
  // The models a chat can pick, and the one picked per thread key.
  models?: { id: string; label: string }[];
  chosenModels?: Record<string, string>;
  // The same for efforts.
  efforts?: { id: string; label: string }[];
  chosenEfforts?: Record<string, string>;
  // The commit choice per thread key. None: Commit.
  chosenCommits?: Record<string, CommitChoice>;
  // Claude's slash commands by project, and the real model name by thread key ("Opus 5.5").
  slashCommands?: Record<string, string[]>;
  modelNames?: Record<string, string>;
  // Your plan's limits, as each provider last reported them, and what Elaia itself spent in the
  // last 5 hours and 7 days (dollars at API prices).
  usage?: { limits: ProviderLimits[]; spent: { session: number; week: number } };
  // Messages waiting for a busy chat, by thread key.
  queued?: Record<string, number>;
  // Agents each chat has running now, by thread key: what each was asked, and its latest step.
  agents?: Record<string, LiveAgent[]>;
  // What the right column's top shows, by thread key. Chats with nothing to show are left out.
  buttons?: Record<string, ChatButtons>;
  // Thread keys with a chat turn running.
  busy: string[];
  // Who answers the chats now ("Claude", "Copilot").
  agentName?: string;
  // Debug mode is on: each chat's full log is saved.
  debugMode?: boolean;
}

export interface SearchHit {
  project: string;
  path: string;
  title: string;
  snippet: string;
}

// Words an agent is typing now: the turn they belong to, when they began, and the words so far.
export interface Typing {
  turn: string;
  at: string;
  text: string;
}

// An agent a chat has running: what it was asked, its latest step, and its steps so far.
export interface LiveAgent {
  id: string;
  about: string;
  doing: string;
  steps: string[];
  // It runs in the background: it goes on after the turn that started it.
  background?: boolean;
}

// What the right column's top shows for a chat. A button is not a chat line: it shows when the
// ticket's or epic's state fits, and nothing has to close it.
export interface ChatButtons {
  // Plain lines over the buttons: the plan's goal, why the worktree is gone.
  says: string[];
  // Presses. None while the chat is busy or a coder works.
  buttons: LineAction[];
  // They open something and hold nothing.
  links: LineAction[];
}

export const NO_BUTTONS: ChatButtons = { says: [], buttons: [], links: [] };
