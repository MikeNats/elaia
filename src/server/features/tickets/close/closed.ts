import { isEnded, type ChatRef, type Ticket } from '@/shared';
import { keepNow } from '../../chats/saveToRepo';
import { onTool, updateNotebook } from '../notebook';
import { note, workflowOf } from '../../chats/addLines';
import { showCard } from '../../cards/show';
import type { AppState } from '../../../store/types';

// A ticket left the open list: it was closed or cancelled. Its notebook and chat say so once,
// its card goes, and its chat is written into the repo. `now`: the tool's last word on it, if any.
export function noteEnded(app: AppState, projectPath: string, old: Ticket, now: Ticket | null) {
  const ref = { project: projectPath, thread: old.id };
  const last = now ?? { ...old, stage: 'closed' as const };
  updateNotebook(app, ref, (book) => onTool(book, last, app.deps.now()));
  note(app, ref, 'progress', last.stage === 'cancelled' ? 'Ticket cancelled' : 'Ticket closed');
  showCard(app, ref);
  publishChat(app, ref);
}

// The last write of a closed ticket's chat into the repo's .elaia/chats/. Never a worktree.
function publishChat(app: AppState, ref: ChatRef): string | null {
  const { store } = app.deps;
  if (store.published.has(ref)) return null;
  const file = keepNow(app, ref);
  store.published.mark(ref);
  return file;
}

// The tickets just read become the project's. A ticket gone from the list was closed or
// cancelled: every page that shows its chat goes back to the project chat.
export function takeTickets(app: AppState, project: string, now: Ticket[]): void {
  const state = app.projects.get(project);
  if (!state) return;
  const open = new Set(now.map((t) => t.id));
  for (const t of state.tickets) {
    if (!open.has(t.id)) app.deps.post({ type: 'closed', ref: { project, thread: t.id } });
  }
  state.tickets = now;
}

// The tool's word on the tickets its list left out, asked once. Still open, or a read that failed
// (its state file half written, say): it did not end, so it stays. Gone, or closed: it ended.
export async function withLeftOut(app: AppState, projectPath: string, tickets: Ticket[]) {
  const listed = new Set(tickets.map((t) => t.id));
  const known = [
    ...(app.projects.get(projectPath)?.tickets ?? []),
    ...app.deps.store.notebooks.openTickets(projectPath),
  ];
  const left = new Map(known.filter((t) => !listed.has(t.id)).map((t) => [t.id, t]));
  const workflow = workflowOf(app, projectPath);
  const fresh = await Promise.all(
    [...left.values()].map(async (old) => {
      const now = await workflow.ticket(projectPath, old.id).catch(() => old);
      return [old.id, now] as const;
    }),
  );
  const stays = fresh.flatMap(([, t]) => (t && !isEnded(t) ? [t] : []));
  const ended = new Map(fresh.filter(([, t]) => !t || isEnded(t)));
  return { open: [...tickets, ...stays], ended };
}
