import { z } from 'zod';

// Every kind of line a thread can hold. A closed list, so a switch can be exhaustive. Keep old
// ones ('needs-you', 'approval'): a saved line with an unknown kind would be lost.
export const ENTRY_KINDS = [
  'you',
  'agent',
  'question',
  // An old saved card. Elaia makes none now: it stays readable and never shows.
  'approval',
  'progress',
  'finding',
  // A finished run's own report: kept for the right panel, never shown in the chat.
  'report',
  'needs-you',
  'tool',
  'tool-result',
  'error',
  // What the ticket is, at the top of its chat. Made when the chat opens; never kept.
  'intro',
  // Your Clear: the next agent starts fresh and sees nothing above this line.
  'cleared',
  // Old marks that closed a card. Elaia makes none now: they stay readable and never show.
  'answered',
  'dropped',
] as const;
export type LineKind = (typeof ENTRY_KINDS)[number];

// Buttons Elaia no longer has. Old saved chats hold them: they stay readable, so no old line is
// lost. They never show.
const OLD_ACTION_KINDS = [
  'reply',
  'merge',
  'tool-answer',
  'keep-rules',
  'trust',
  'not-trust',
  'inspect-retry',
  'allow',
  'use-tool',
  'pick-tool',
  'use-default',
  'run-plugin',
  'not-run-plugin',
  'setup',
  'skip-setup',
  'setup-step',
] as const;

// What a button does. `value` is the ticket, epic, address or file it acts on. Only `open` shows
// in a chat line; the others are the right column's.
export const ACTION_KINDS = [
  'push',
  'approve-epic',
  'approve-tickets',
  // A new epic's chat: brainstorm done, cut the tickets now. `value` is the epic's slug.
  'cut-epic',
  'open',
  'close',
  'cancel',
  // Build a planned ticket: its worktree, then its own chat starts the build.
  'start',
  // Open the ticket's running app in your browser: `value` is its address.
  'open-app',
  // Open a file of the project in the editor: `value` is its path inside the project.
  'open-file',
  // Who answers the chats: `value` is claude or copilot.
  'pick-agent',
  // Ask the agents again whether they are logged in. No `value`.
  'check-login',
  // A chat's ask to change a setting: `value` is yes:<the ask's hash>, or no.
  'answer-ask',
  ...OLD_ACTION_KINDS,
] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export const SOURCES = ['chat', 'tool'] as const;
// Older chat files call the workflow tool's lines by the tool's name.
const sourceOf = (raw: unknown) => (raw === 'chat' ? 'chat' : 'tool');

// Older chat files may hold a button Elaia no longer has (Next step): it goes, the line stays.
const knownKind = (a: unknown) =>
  (ACTION_KINDS as readonly unknown[]).includes((a as { kind?: unknown } | null)?.kind);
const knownActions = (raw: unknown) => (Array.isArray(raw) ? raw.filter(knownKind) : raw);

export const LineActionSchema = z.object({
  kind: z.enum(ACTION_KINDS),
  label: z.string(),
  value: z.string(),
  // Old saved buttons may name the thread they acted on.
  thread: z.string().optional(),
});
export type LineAction = z.infer<typeof LineActionSchema>;

export const ChatLineSchema = z.object({
  at: z.string(),
  kind: z.enum(ENTRY_KINDS),
  text: z.string(),
  // Hidden entries sit behind "show details".
  shown: z.boolean(),
  source: z.preprocess(sourceOf, z.enum(SOURCES)),
  actions: z.preprocess(knownActions, z.array(LineActionSchema)).optional(),
  // Your line's photos: paths inside Elaia's store ("uploads/…").
  images: z.array(z.string()).optional(),
  // An old saved card's name.
  card: z.string().optional(),
  // Who wrote an agent's reply ("Claude", "Copilot"). Old lines have none.
  agent: z.string().optional(),
});
export type ChatLine = z.infer<typeof ChatLineSchema>;

// The project chat uses this name; every other thread is named by its ticket id.
export const MAIN_CHAT = 'project';

// The Settings page of a project: a page, never a chat.
export const SETTINGS_PAGE = 'settings';

// Each epic has its own chat, named after the epic's folder. Ticket ids start with a date.
const EPIC_PREFIX = 'epic-';
export const epicChat = (slug: string) => `${EPIC_PREFIX}${slug}`;
export const epicSlugOf = (thread: string): string | null =>
  thread.startsWith(EPIC_PREFIX) ? thread.slice(EPIC_PREFIX.length) : null;

// An epic's ticket that has no ticket in the tool yet: a page with its plan, no chat.
const TODO_PREFIX = 'todo-';
export const todoChat = (slug: string, key: string) => `${TODO_PREFIX}${slug}~${key}`;
export function todoOf(thread: string): { slug: string; key: string } | null {
  if (!thread.startsWith(TODO_PREFIX)) return null;
  const [slug, key] = thread.slice(TODO_PREFIX.length).split('~');
  return slug && key ? { slug, key } : null;
}

// A chat you opened with the + button: like the main chat, with no ticket. Elaia makes its name.
const PLAIN_PREFIX = 'chat-';
export const plainChat = (n: number) => `${PLAIN_PREFIX}${n}`;
export const isPlainChat = (thread: string) => thread.startsWith(PLAIN_PREFIX);
// The chats about the whole project, not one ticket: the main chat and those from +.
export const isProjectChat = (thread: string) => thread === MAIN_CHAT || isPlainChat(thread);

// A ticket id, epic slug or epic ticket key from outside: no '/', no '..', and no leading '-'
// (a tool would read it as an option).
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const isSafeName = (name: string): boolean =>
  name.length <= 200 && SAFE_NAME.test(name) && !name.includes('..');

// Names Elaia keeps for its own chats: never a ticket id, or the ticket gets the wrong chat.
export const isReservedChat = (name: string): boolean =>
  name === SETTINGS_PAGE ||
  name === MAIN_CHAT ||
  name.startsWith(EPIC_PREFIX) ||
  name.startsWith(TODO_PREFIX) ||
  isPlainChat(name);

// 'project', 'epic-<slug>', a ticket id, or 'todo-<slug>~<key>'.
export function isChatName(thread: string): boolean {
  const todo = todoOf(thread);
  if (!todo) return isSafeName(thread);
  return isSafeName(todo.slug) && isSafeName(todo.key) && thread === todoChat(todo.slug, todo.key);
}

// Which chat: its project, and its thread name.
export interface ChatRef {
  project: string;
  thread: string;
}

export const chatKey = (ref: ChatRef): string => `${ref.project}::${ref.thread}`;

export function sameRef(a: ChatRef | null, b: ChatRef | null): boolean {
  return a !== null && b !== null && a.project === b.project && a.thread === b.thread;
}

// Photos in a message: at most 5, each at most 5 MB, of these types only.
export const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;
export const MAX_PHOTOS = 5;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

// A photo as the webview sends it: base64 data (a 5 MB file is under 7 million characters).
export const ImageSchema = z.strictObject({
  name: z.string().max(200),
  mediaType: z.enum(PHOTO_TYPES),
  data: z.string().max(7_000_000),
});
export type Image = z.infer<typeof ImageSchema>;

// A photo Elaia saved: its path inside the store ("uploads/…"), and its type.
export interface Photo {
  file: string;
  mediaType: string;
}
