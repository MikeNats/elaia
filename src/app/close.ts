import { syncInspect } from './inspect';
import { diffTicket } from '@/track';
import type { ThreadRef, Ticket } from '@/shared';
import { keepNow } from './keep';
import { record, workflowOf } from './record';
import type { AppState } from './types';

// A ticket left the open list: it was closed or cancelled. Say so, then publish its thread.
export async function closeTicket(app: AppState, projectPath: string, old: Ticket): Promise<void> {
  const ref = { project: projectPath, thread: old.id };
  const now = await workflowOf(app, projectPath)
    .ticket(projectPath, old.id)
    .catch(() => null);
  record(app, ref, diffTicket(old, now ?? { ...old, stage: 'closed' }, app.deps.now()));
  publishThread(app, ref);
}

// The last write of a closed ticket's chat into the repo's .elaia/chats/. Never a worktree.
export function publishThread(app: AppState, ref: ThreadRef): string | null {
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
