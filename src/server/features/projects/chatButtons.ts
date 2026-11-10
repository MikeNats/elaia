import { epicChat, type ChatButtons, type Ticket } from '@/shared';
import type { AppState } from '@/server/store/inMemory';
import { epicButtons } from '@/server/features/epics/epicChat';
import { changedSinceApproved, trustedEpics } from '@/server/store/guardrails/tools/trustedEpics';
import { planOf } from '@/server/features/tickets/plan/planTicket';
import { ticketButtons } from '@/server/features/tickets/ticketButtons';
import { worktreeGone } from '@/server/features/tickets/running/followTickets';

type ByThread = [string, ChatButtons][];

function ofTickets(app: AppState, project: string, tickets: Ticket[]): ByThread {
  return tickets.flatMap((t) => {
    const ref = { project, thread: t.id };
    const book = app.deps.store.notebooks.read(ref);
    if (!book) return [];
    const plan = !t.started && t.specPath ? planOf(app, project, t) : null;
    return [[t.id, ticketButtons(book, plan, worktreeGone(app, ref))] as [string, ChatButtons]];
  });
}

function ofEpics(app: AppState, project: string): ByThread {
  return trustedEpics(app, project).flatMap(({ slug, epic }) => {
    if (!epic) return [];
    const changed = changedSinceApproved(app, project, slug, epic);
    return [[epicChat(slug), epicButtons(slug, epic, changed)] as [string, ChatButtons]];
  });
}

const hasSomething = ([, b]: [string, ChatButtons]) =>
  b.says.length + b.buttons.length + b.links.length > 0;

// What each chat of this project offers, from the tickets as they are now. Worked out on a refresh:
// it reads files, and a screen update comes far more often.
export function updateButtons(app: AppState, project: string, tickets: Ticket[]): void {
  const all = [...ofTickets(app, project, tickets), ...ofEpics(app, project)];
  app.buttons.set(project, Object.fromEntries(all.filter(hasSomething)));
}
