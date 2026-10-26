import { diffTicket } from '@/track';
import type { FinishedRun, ThreadRef, Ticket } from '@/shared';
import { closeTicket, publishThread } from './close';
import { copyRuns } from './runs';
import { note, notifyIfNeeded, record, workflowOf } from './record';
import { explainStop, stopMoved } from './nextStep';
import { offerGoneWorktrees } from './worktreeGone';
import type { AppState } from './types';

// Writes what changed into each ticket's thread. Returns the tickets whose background run just ended.
// A ticket that closed while Elaia was being updated: say so, and write its chat into the repo.
async function closedDuringUpdate(app: AppState, ref: ThreadRef): Promise<void> {
  const now = await workflowOf(app, ref.project)
    .ticket(ref.project, ref.thread)
    .catch(() => null);
  note(app, ref, 'progress', now?.stage === 'cancelled' ? 'Ticket cancelled' : 'Ticket closed');
  publishThread(app, ref);
}

export async function track(
  app: AppState,
  projectPath: string,
  tickets: Ticket[],
  // True when the next step runs by itself right after this look (trusted, auto next step on).
  stepsFollow = false,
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
    const open = new Set(ids);
    for (const id of store.views.oldIds(projectPath).filter((x) => !open.has(x)))
      await closedDuringUpdate(app, refOf(id));
    store.views.write(projectPath, Object.fromEntries(tickets.map((t) => [t.id, t])));
    return [];
  }
  const ended: { id: string; roles: string[] }[] = [];
  const held = new Set<string>();
  for (const ticket of tickets) {
    const ref = refOf(ticket.id);
    const seen = old[ticket.id] !== undefined;
    // A run's end first, then what changed: "QA done: …" comes before the Ready card.
    const roles = copyRuns(app, ref, runs[ticket.id] ?? [], seen, ticket);
    if (roles.length > 0) {
      ended.push({ id: ticket.id, roles });
      stopMoved(app, ref);
    }
    // A run just ended and the next step follows: it may move the ticket on (a blocking review
    // starts the fixing coder), so its stop waits for the look after that step.
    const hold = stepsFollow && roles.length > 0;
    const all = diffTicket(old[ticket.id], ticket, now());
    const entries = hold ? all.filter((e) => e.kind !== 'needs-you') : all;
    if (entries.length < all.length) held.add(ticket.id);
    record(app, ref, entries);
    // The first look at a project would ring for every old ticket. The tree shows those.
    if (seen) notifyIfNeeded(app, ref, entries);
    const stop = seen && entries.find((e) => e.kind === 'needs-you');
    if (stop) explainStop(app, ref, stop.text, ticket.personSteps);
  }
  const open = new Set(tickets.map((t) => t.id));
  for (const [id, view] of Object.entries(old)) {
    if (!open.has(id)) await closeTicket(app, projectPath, view);
  }
  offerGoneWorktrees(app, projectPath, tickets);
  // A held stop is kept out of the saved view, so the next look still sees it as new.
  const saved = (t: Ticket) =>
    held.has(t.id) ? { ...t, waitsForYou: old[t.id]?.waitsForYou ?? null } : t;
  store.views.write(projectPath, Object.fromEntries(tickets.map((t) => [t.id, saved(t)])));
  return ended;
}
