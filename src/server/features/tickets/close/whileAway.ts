import type { FinishedRun, Ticket } from '@/shared';
import { noteEnded } from './closed';
import { onTool, updateNotebook } from '../notebook';
import { noteEndedRuns } from '../runs/ended';
import { workflowOf } from '../../chats/addLines';
import { lookForGoneWorktrees } from '../worktreeGone';
import { ringWhenReady } from '../ringWhenReady';
import type { AppState } from '../../../store/types';

// Writes each open ticket into its notebook and its run ends into its chat, and closes the tickets
// the tool says ended (`ended`: its last word on each).
export async function track(
  app: AppState,
  projectPath: string,
  tickets: Ticket[],
  ended: ReadonlyMap<string, Ticket | null>,
): Promise<void> {
  const { store, now } = app.deps;
  const refOf = (id: string) => ({ project: projectPath, thread: id });
  // One ask for every ticket's ended runs. Not now (a close running, say): the next look again.
  const ids = tickets.map((t) => t.id);
  const copied = ids.flatMap((id) => store.runs.keys(refOf(id)));
  const runs = await workflowOf(app, projectPath)
    .finishedRuns(projectPath, ids, copied)
    .catch(() => ({}) as Record<string, FinishedRun[]>);
  for (const ticket of tickets) {
    const ref = refOf(ticket.id);
    const before = store.notebooks.read(ref);
    // The first look marks old runs quietly: they are history, not news.
    noteEndedRuns(app, ref, runs[ticket.id] ?? [], before !== null, ticket);
    updateNotebook(app, ref, (book) => onTool(book, ticket, now()));
    ringWhenReady(app, ref, before, ticket);
  }
  const listed = new Set(ids);
  for (const old of store.notebooks.openTickets(projectPath))
    if (!listed.has(old.id)) noteEnded(app, projectPath, old, ended.get(old.id) ?? null);
  lookForGoneWorktrees(app, projectPath, tickets);
}
