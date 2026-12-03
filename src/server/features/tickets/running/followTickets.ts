import { type FinishedRun, type Ticket, isEnded, type ChatRef, chatKey } from '@/shared';
import { workflowOf } from '@/server/features/setup/projectTool';
import type { AppState, Uses } from '@/server/store/inMemory';
import { keepNow } from '@/server/features/chats/output/saveToRepo';
import { note } from '@/server/features/chats/output/chatLines';
import { onTool, updateNotebook } from './notebook';
import { noteMove, ringWhenReady, tellNews } from './news';
import { lookForGoneWorktrees } from './goneWorktrees';

// Writes each open ticket into its notebook and its run ends into its chat, and notes the tickets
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
  const workflow = workflowOf(app, projectPath);
  const runs = await workflow
    .finishedRuns(projectPath, ids)
    .catch(() => ({}) as Record<string, FinishedRun[]>);
  for (const ticket of tickets) {
    const ref = refOf(ticket.id);
    const before = store.notebooks.read(ref);
    // A coder just started, and you wait for it anyway: the chat's next turn starts fresh. Not
    // when the chat is the coder: a fresh claude would stop it.
    const started = ticket.builder === 'running' && before?.ticket.builder !== 'running';
    if (started && !workflow.coderInChat) {
      app.freshNext.add(chatKey(ref));
    }
    // The first look marks old runs quietly: they are history, not news.
    tellNews(app, ref, ticket, runs[ticket.id] ?? [], before !== null);
    updateNotebook(app, ref, (book) => onTool(book, ticket, now()));
    ringWhenReady(app, ref, before, ticket);
  }
  const listed = new Set(ids);
  for (const old of store.notebooks.openTickets(projectPath))
    if (!listed.has(old.id)) noteEnded(app, projectPath, old, ended.get(old.id) ?? null);
  lookForGoneWorktrees(app, projectPath, tickets);
}

// A ticket left the open list: it was closed or cancelled. Its notebook and chat say so once, and
// its chat is written into the repo. `now`: the tool's last word on it, if any.
export function noteEnded(app: AppState, projectPath: string, old: Ticket, now: Ticket | null) {
  const ref = { project: projectPath, thread: old.id };
  const last = now ?? { ...old, stage: 'closed' as const };
  updateNotebook(app, ref, (book) => onTool(book, last, app.deps.now()));
  // A change that came in the same look as the close is still told, before it.
  for (const move of now?.moves ?? []) noteMove(app, ref, move, true);
  note(app, ref, 'progress', last.stage === 'cancelled' ? 'Ticket cancelled' : 'Ticket closed');
  publishChat(app, ref);
}

// The last write of a closed ticket's chat into the repo's .elaia/chats/. Never a worktree.
function publishChat(app: Uses<'deps'>, ref: ChatRef): string | null {
  const { store } = app.deps;
  if (store.published.has(ref)) return null;
  const file = keepNow(app, ref);
  store.published.mark(ref);
  return file;
}

// The tickets just read become the project's. A ticket gone from the list was closed or
// cancelled: every page that shows its chat goes back to the project chat.
export function takeTickets(app: Uses<'deps' | 'projects'>, project: string, now: Ticket[]): void {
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
