import { diffTicket } from '@/track';
import type { Ticket } from '@/shared';
import { closeTicket } from './close';
import { copyRuns } from './runs';
import { notifyIfNeeded, record } from './record';
import { explainStop, stopMoved } from './nextStep';
import { offerGoneWorktrees } from './worktreeGone';
import type { AppState } from './types';

// Writes what changed into each ticket's thread. Returns the tickets whose background run just ended.
export async function track(
  app: AppState,
  projectPath: string,
  tickets: Ticket[],
): Promise<{ id: string; roles: string[] }[]> {
  const { store, now } = app.deps;
  const old = store.views.read(projectPath);
  // Just updated: the last look was kept in an older shape. Copy what is there quietly.
  if (store.views.upgrading(projectPath)) {
    for (const t of tickets) await copyRuns(app, projectPath, t.id, false);
    store.views.write(projectPath, Object.fromEntries(tickets.map((t) => [t.id, t])));
    return [];
  }
  const ended: { id: string; roles: string[] }[] = [];
  for (const ticket of tickets) {
    const ref = { project: projectPath, thread: ticket.id };
    const seen = old[ticket.id] !== undefined;
    // A run's end first, then what changed: "Review finished" comes before the Ready card.
    const roles = await copyRuns(app, projectPath, ticket.id, seen);
    if (roles.length > 0) {
      ended.push({ id: ticket.id, roles });
      stopMoved(app, ref);
    }
    const entries = diffTicket(old[ticket.id], ticket, now());
    record(app, ref, entries);
    // The first look at a project would ring for every old ticket. The tree shows those.
    if (seen) notifyIfNeeded(app, ref, entries);
    const stop = seen && entries.find((e) => e.kind === 'needs-you');
    if (stop) explainStop(app, ref, stop.text);
  }
  const open = new Set(tickets.map((t) => t.id));
  for (const [id, view] of Object.entries(old)) {
    if (!open.has(id)) await closeTicket(app, projectPath, view);
  }
  offerGoneWorktrees(app, projectPath, tickets);
  store.views.write(projectPath, Object.fromEntries(tickets.map((t) => [t.id, t])));
  return ended;
}
