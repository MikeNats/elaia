import { diffTicket } from '@/track';
import type { FinishedRun, Ticket } from '@/shared';
import { closeTicket } from './close';
import { copyRuns } from './runs';
import { notifyIfNeeded, record, workflowOf } from './record';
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
  const refOf = (id: string) => ({ project: projectPath, thread: id });
  // One ask for every ticket's ended runs. Not now (a close running, say): the next look again.
  const ids = tickets.map((t) => t.id);
  const copied = ids.flatMap((id) => store.runs.keys(refOf(id)));
  const runs = await workflowOf(app, projectPath)
    .finishedRuns(projectPath, ids, copied)
    .catch(() => ({}) as Record<string, FinishedRun[]>);
  // Just updated: the last look was kept in an older shape. Copy what is there quietly.
  if (store.views.upgrading(projectPath)) {
    for (const t of tickets) copyRuns(app, refOf(t.id), runs[t.id] ?? [], false);
    store.views.write(projectPath, Object.fromEntries(tickets.map((t) => [t.id, t])));
    return [];
  }
  const ended: { id: string; roles: string[] }[] = [];
  for (const ticket of tickets) {
    const ref = refOf(ticket.id);
    const seen = old[ticket.id] !== undefined;
    // A run's end first, then what changed: "Review finished" comes before the Ready card.
    const roles = copyRuns(app, ref, runs[ticket.id] ?? [], seen);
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
