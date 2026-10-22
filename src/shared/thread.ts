import { z } from 'zod';

// Every kind of line a thread can hold. A closed list, so a switch can be exhaustive.
export const ENTRY_KINDS = [
  'you',
  'agent',
  'question',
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
  // Closes a card: its text is the card's key. Saved, never shown.
  'answered',
  // Closes a card that no longer fits, and hides it. Saved, never shown.
  'dropped',
] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

// What a button on an entry does. `value` is the message, tool or ticket it acts on.
export const ACTION_KINDS = [
  'reply',
  'allow',
  'advance',
  'push',
  'setup',
  'skip-setup',
  // A button on a setup card: `value` is "<step>:<choice>".
  'setup-step',
  'approve-epic',
  'approve-tickets',
  'open',
  'merge',
  'close',
  'cancel',
  // Start the coder on a planned ticket: its worktree, its coder, its own chat.
  'start',
  // The trust card in a project's main chat. trust: `value` is the hash of what it listed.
  'trust',
  'not-trust',
  // The workflow tool card: use this tool (`value` is its id, or "none"), or see all of them.
  'use-tool',
  'pick-tool',
  // The first card of a new project: install and use the default workflow.
  'use-default',
  // Open the ticket's running app in your browser: `value` is its address.
  'open-app',
  // Open a file of the project in the editor: `value` is its path inside the project.
  'open-file',
  // The card for a plugin command you typed: run it, or not. `value` is the card's id.
  'run-plugin',
  'not-run-plugin',
  // The tool's own question: `value` is "<ask>:<choice>", `thread` its ticket.
  'tool-answer',
  // A step only a person may do: `value` is its command, `thread` its ticket.
  'terminal',
  // Inspect could not explain a moment: write the note again. `value` is the ticket.
  'inspect-retry',
] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export const SOURCES = ['chat', 'tool'] as const;
// Older chat files call the workflow tool's lines by the tool's name.
const sourceOf = (raw: unknown) => (raw === 'chat' ? 'chat' : 'tool');

export const EntryActionSchema = z.object({
  kind: z.enum(ACTION_KINDS),
  label: z.string(),
  value: z.string(),
  // The thread it acts on, when not the one it is shown in (a ticket's card in its epic chat).
  thread: z.string().optional(),
});
export type EntryAction = z.infer<typeof EntryActionSchema>;

export const ThreadEntrySchema = z.object({
  at: z.string(),
  kind: z.enum(ENTRY_KINDS),
  text: z.string(),
  // Hidden entries sit behind "show details".
  shown: z.boolean(),
  source: z.preprocess(sourceOf, z.enum(SOURCES)),
  actions: z.array(EntryActionSchema).optional(),
  // A long part of a card (the trust card's command list), folded until you open it.
  more: z.string().optional(),
  // Your line's photos: paths inside Elaia's store ("uploads/…").
  images: z.array(z.string()).optional(),
});
export type ThreadEntry = z.infer<typeof ThreadEntrySchema>;

// The project chat uses this name; every other thread is named by its ticket id.
export const PROJECT_THREAD = 'project';

// Each epic has its own chat, named after the epic's folder. Ticket ids start with a date.
const EPIC_PREFIX = 'epic-';
export const epicThread = (slug: string) => `${EPIC_PREFIX}${slug}`;
export const epicSlugOf = (thread: string): string | null =>
  thread.startsWith(EPIC_PREFIX) ? thread.slice(EPIC_PREFIX.length) : null;

// An epic's ticket that has no ticket in the tool yet: a page with its plan, no chat.
const TODO_PREFIX = 'todo-';
export const todoThread = (slug: string, key: string) => `${TODO_PREFIX}${slug}~${key}`;
export function todoOf(thread: string): { slug: string; key: string } | null {
  if (!thread.startsWith(TODO_PREFIX)) return null;
  const [slug, key] = thread.slice(TODO_PREFIX.length).split('~');
  return slug && key ? { slug, key } : null;
}

// A ticket id, epic slug or epic ticket key from outside: no '/', no '..', and no leading '-'
// (a tool would read it as an option).
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const isSafeName = (name: string): boolean =>
  name.length <= 200 && SAFE_NAME.test(name) && !name.includes('..');

// Names Elaia keeps for its own chats: never a ticket id, or the ticket gets the wrong chat.
export const isReservedThread = (name: string): boolean =>
  name === PROJECT_THREAD || name.startsWith(EPIC_PREFIX) || name.startsWith(TODO_PREFIX);

// 'project', 'epic-<slug>', a ticket id, or 'todo-<slug>~<key>'.
export function isThreadName(thread: string): boolean {
  const todo = todoOf(thread);
  if (!todo) return isSafeName(thread);
  return (
    isSafeName(todo.slug) && isSafeName(todo.key) && thread === todoThread(todo.slug, todo.key)
  );
}

export interface ThreadRef {
  project: string;
  thread: string;
}

export const threadKey = (ref: ThreadRef): string => `${ref.project}::${ref.thread}`;

export function sameRef(a: ThreadRef | null, b: ThreadRef | null): boolean {
  return a !== null && b !== null && a.project === b.project && a.thread === b.thread;
}
