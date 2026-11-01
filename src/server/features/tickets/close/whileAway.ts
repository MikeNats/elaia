import type { FinishedRun, Ticket } from '@/shared';
import { closeTicket } from './closed';
import { onTool, updateNotebook } from '../notebook';
import { copyRuns } from '../runs/copy';
import { workflowOf } from '../../chats/addLines';
import { offerGoneWorktrees } from '../worktreeGone';
import type { AppState } from '../../../store/types';

// Writes each listed ticket into its notebook and its run ends into its chat, and closes the
// tickets the list left. Returns the open ones: the listed, and any it left out that the tool
// still reads open.
export async function track(
  app: AppState,
  projectPath: string,
  tickets: Ticket[],
): Promise<Ticket[]> {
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
    const seen = store.notebooks.read(ref) !== null;
    // The first look copies old runs quietly: they are history, not news.
    copyRuns(app, ref, runs[ticket.id] ?? [], seen, ticket);
    updateNotebook(app, ref, (book) => onTool(book, ticket, now()));
  }
  const listed = new Set(ids);
  const open = [...tickets];
  // One the list left out that the tool still reads open stays in the list.
  const stays = (t: Ticket | null) => {
    if (t) open.push(t);
  };
  for (const old of store.notebooks.openTickets(projectPath))
    if (!listed.has(old.id)) stays(await closeTicket(app, projectPath, old));
  offerGoneWorktrees(app, projectPath, tickets);
  return open;
}
