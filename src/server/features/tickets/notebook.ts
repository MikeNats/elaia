import type { ChatRef, Ticket } from '@/shared';
import type { Notebook, NotebookLine, PressStep } from '@/server/store/saved';
import type { AppState } from '../../store/types';

type ToolLine = Extract<NotebookLine, { kind: 'tool' }>;
type CardLine = Extract<NotebookLine, { kind: 'card' }>;
const isTool = (l: NotebookLine): l is ToolLine => l.kind === 'tool';
const isCard = (l: NotebookLine): l is CardLine => l.kind === 'card';

// The tool's facts a card needs: where the ticket is, its PR, why it stopped.
const factsOf = (t: Ticket, at: string): ToolLine => ({
  at,
  kind: 'tool',
  stage: t.stage,
  prUrl: t.prUrl,
  waits: t.waitsForYou,
});
const sameFacts = (a: ToolLine | undefined, b: ToolLine) =>
  a !== undefined && a.stage === b.stage && a.prUrl === b.prUrl && a.waits === b.waits;

// The tool's newest look: it always gives the stage (the tool wins). Its facts join the
// history only when they changed, so a refresh with nothing new adds nothing.
export function onTool(book: Notebook | null, ticket: Ticket, at: string): Notebook {
  const history = book?.history ?? [];
  const line = factsOf(ticket, at);
  const changed = !sameFacts(history.findLast(isTool), line);
  return { stage: ticket.stage, ticket, history: changed ? [...history, line] : history };
}

// Your press of one of the ticket's steps.
export const onPress = (book: Notebook, step: PressStep, at: string): Notebook => ({
  ...book,
  history: [...book.history, { at, kind: 'press', step }],
});

// The card Elaia showed in the ticket's chat, by its name.
export const onCard = (book: Notebook, name: string, at: string): Notebook => ({
  ...book,
  history: [...book.history, { at, kind: 'card', name }],
});

// Elaia woke the ticket's chat to tell you why it stopped.
export const onTell = (book: Notebook, reason: string, at: string): Notebook => ({
  ...book,
  history: [...book.history, { at, kind: 'tell', reason }],
});

// The newest PR link the tool ever gave: a ticket with one never offers Create the PR.
export const prLink = (book: Notebook): string | null =>
  book.history.filter(isTool).findLast((l) => l.prUrl !== null)?.prUrl ?? null;

// How often the tool's facts changed, and the last card shown: a card rings only when new.
export const toolLines = (book: Notebook) => book.history.filter(isTool).length;
export const lastCard = (book: Notebook): string | null =>
  book.history.findLast(isCard)?.name ?? null;

// The one way a notebook changes: the leader window reads it, changes it, writes it whole.
// Another window only reads. `change` gives null: nothing to write.
export function updateNotebook(
  app: AppState,
  ref: ChatRef,
  change: (book: Notebook | null) => Notebook | null,
): Notebook | null {
  const before = app.deps.store.notebooks.read(ref);
  if (!app.deps.isLeader()) return before;
  const after = change(before);
  if (after) app.deps.store.notebooks.write(ref, after);
  return after ?? before;
}

// Your press, in the ticket's notebook. A ticket with no notebook yet gets none.
export const notePress = (app: AppState, ref: ChatRef, step: PressStep) =>
  updateNotebook(app, ref, (book) => book && onPress(book, step, app.deps.now()));
