import { isEnded, type FinishedRun, type ChatRef, type Ticket } from '@/shared';
import { closeTicket, publishChat } from './closed';
import { onTool, updateNotebook } from '../notebook';
import { copyRuns } from '../runs/copy';
import { note, workflowOf } from '../../chats/addLines';
import { offerGoneWorktrees } from '../worktreeGone';
import type { AppState } from '../../../store/types';

// A ticket that closed while Elaia was being updated: say so, and keep its chat. Returns it if
// the tool still reads it open.
async function closedDuringUpdate(app: AppState, ref: ChatRef): Promise<Ticket | null> {
  const now = await workflowOf(app, ref.project)
    .ticket(ref.project, ref.thread)
    .catch(() => null);
  // The tool still reads it open: nothing ended. The next refresh decides (the tool wins).
  if (now && !isEnded(now)) return now;
  note(app, ref, 'progress', now?.stage === 'cancelled' ? 'Ticket cancelled' : 'Ticket closed');
  publishChat(app, ref);
  return null;
}

// Writes each listed ticket into its notebook and its run ends into its chat, and closes the
// tickets the list left. Returns the tickets seen for the first time (no notebook yet), and
// the open ones: the listed, and any it left out that the tool still reads open.
export async function track(
  app: AppState,
  projectPath: string,
  tickets: Ticket[],
): Promise<{ firstLook: Set<string>; open: Ticket[] }> {
  const { store, now } = app.deps;
  const refOf = (id: string) => ({ project: projectPath, thread: id });
  // One ask for every ticket's ended runs. Not now (a close running, say): the next look again.
  const ids = tickets.map((t) => t.id);
  const copied = ids.flatMap((id) => store.runs.keys(refOf(id)));
  const runs = await workflowOf(app, projectPath)
    .finishedRuns(projectPath, ids, copied)
    .catch(() => ({}) as Record<string, FinishedRun[]>);
  const firstLook = new Set<string>();
  for (const ticket of tickets) {
    const ref = refOf(ticket.id);
    const seen = store.notebooks.read(ref) !== null;
    if (!seen) firstLook.add(ticket.id);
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
  // Just updated: one the old picture file knew, not listed and with no notebook, ended meanwhile.
  for (const id of store.notebooks.oldIds(projectPath))
    if (!listed.has(id) && !store.notebooks.read(refOf(id)))
      stays(await closedDuringUpdate(app, refOf(id)));
  store.notebooks.dropOld(projectPath);
  offerGoneWorktrees(app, projectPath, tickets);
  return { firstLook, open };
}
