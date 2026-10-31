import { syncInspect } from '../../inspect/switch';
import { isEnded, type ChatRef, type Ticket } from '@/shared';
import { keepNow } from '../../chats/saveToRepo';
import { onTool, updateNotebook } from '../notebook';
import { note, workflowOf } from '../../chats/addLines';
import { showCard } from '../../cards/show';
import type { AppState } from '../../../store/types';

// A ticket left the open list: it was closed or cancelled. Its notebook and chat say so once,
// its card goes, and its chat is written into the repo. Returns it if the tool still reads it open.
export async function closeTicket(
  app: AppState,
  projectPath: string,
  old: Ticket,
): Promise<Ticket | null> {
  const ref = { project: projectPath, thread: old.id };
  const now = await workflowOf(app, projectPath)
    .ticket(projectPath, old.id)
    .catch(() => null);
  // The tool still reads it open: nothing ended. The next refresh decides (the tool wins).
  if (now && !isEnded(now)) return now;
  const last = now ?? { ...old, stage: 'closed' as const };
  updateNotebook(app, ref, (book) => onTool(book, last, app.deps.now()));
  note(app, ref, 'progress', last.stage === 'cancelled' ? 'Ticket cancelled' : 'Ticket closed');
  showCard(app, ref);
  publishChat(app, ref);
  return null;
}

// The last write of a closed ticket's chat into the repo's .elaia/chats/. Never a worktree.
export function publishChat(app: AppState, ref: ChatRef): string | null {
  const { store } = app.deps;
  if (store.published.has(ref)) return null;
  const file = keepNow(app, ref);
  store.published.mark(ref);
  return file;
}

// The tickets just read become the project's. A ticket gone from the list was closed or
// cancelled: every page that shows its chat goes back to the project chat. Inspect then watches
// the tickets it is on.
export function takeTickets(app: AppState, project: string, now: Ticket[]): void {
  const state = app.projects.get(project);
  if (!state) return;
  const open = new Set(now.map((t) => t.id));
  for (const t of state.tickets) {
    if (!open.has(t.id)) app.deps.post({ type: 'closed', ref: { project, thread: t.id } });
  }
  state.tickets = now;
  syncInspect(app, project);
}

// A ticket the list left out but the tool still reads as open (its state file half written,
// say) did not end: it stays, as the tool reads it now. Gone, or closed: it ended.
export async function withLeftOut(app: AppState, projectPath: string, tickets: Ticket[]) {
  const listed = new Set(tickets.map((t) => t.id));
  const { notebooks } = app.deps.store;
  const known = [
    ...(app.projects.get(projectPath)?.tickets ?? []).map((t) => t.id),
    ...notebooks.openTickets(projectPath).map((t) => t.id),
    ...notebooks.oldIds(projectPath),
  ];
  const left = [...new Set(known)].filter((id) => !listed.has(id));
  const fresh = await Promise.all(
    left.map((id) =>
      workflowOf(app, projectPath)
        .ticket(projectPath, id)
        .catch(() => null),
    ),
  );
  return [...tickets, ...fresh.filter((t): t is Ticket => t !== null && !isEnded(t))];
}
