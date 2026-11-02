import type { ChatRef, Ticket } from '@/shared';
import type { Notebook, NotebookLine } from '@/server/store/saved/tickets';
import type { AppState } from '@/server/store/inMemory';

type ToolLine = Extract<NotebookLine, { kind: 'tool' }>;
const isTool = (l: NotebookLine): l is ToolLine => l.kind === 'tool';

// The tool's facts the buttons need: where the ticket is, its PR, why it stopped.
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

// Elaia woke the ticket's chat to tell you why it stopped.
export const onTell = (book: Notebook, reason: string, at: string): Notebook => ({
  ...book,
  history: [...book.history, { at, kind: 'tell', reason }],
});

// The newest PR link the tool ever gave: a ticket with one never offers Create the PR.
export const prLink = (book: Notebook): string | null =>
  book.history.filter(isTool).findLast((l) => l.prUrl !== null)?.prUrl ?? null;

// The one way a notebook changes: read it, change it, write it whole. `change` gives null:
// nothing to write.
export function updateNotebook(
  app: AppState,
  ref: ChatRef,
  change: (book: Notebook | null) => Notebook | null,
): Notebook | null {
  const before = app.deps.store.notebooks.read(ref);
  const after = change(before);
  if (after) app.deps.store.notebooks.write(ref, after);
  return after ?? before;
}
