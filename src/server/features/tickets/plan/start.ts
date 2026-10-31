import { isEnded, MAIN_CHAT, type Ticket, type ChatRef } from '@/shared';
import type { TicketBrief } from '@/server/services/tools';
import { chatReply } from '../../chats/reply/reply';
import { trustedEpics } from '../../epics/approved';
import { chatLineNow, messageOf, note, addLines, workflowOf, youLine } from '../../chats/addLines';
import type { AppState } from '../../../store/types';

const PLAN_IT = 'Plan this ticket with me';

// A ticket's own chat plans it with you: Elaia starts that turn, the questions come there.
// `shown`: the line the chat shows for it (your own words, when you wrote first).
export function startPlanning(
  app: AppState,
  project: string,
  ticket: TicketBrief,
  shown = PLAN_IT,
): void {
  const ref = { project, thread: ticket.id };
  // The line shows at once; the turn starts once the tool gives its planning prompt.
  addLines(app, ref, [youLine(app, shown)]);
  // Your own first words go to the agent too; the usual start adds nothing.
  const yours = shown !== PLAN_IT;
  void workflowOf(app, project)
    .planPrompt(project, ticket)
    .then((prompt) => chatReply(app, ref, '', yours ? `${prompt}\n\n${shown}` : prompt))
    .catch((err: unknown) => note(app, ref, 'error', messageOf(err)));
}

// You wrote in the chat of a ticket that was never planned (its hand-off was missed, or it
// was made in a terminal): that first turn plans it, as the hand-off would have.
export function planOnFirstLine(app: AppState, ref: ChatRef, text: string): boolean {
  const t = app.projects.get(ref.project)?.tickets.find((x) => x.id === ref.thread);
  if (!t || isEnded(t) || t.started || t.specPath || inEpic(app, ref.project, t.id)) return false;
  if (app.deps.store.threads.read(ref).some((e) => e.kind === 'you')) return false;
  const title = t.title ?? t.id;
  startPlanning(app, ref.project, { id: t.id, title, brief: text, epic: null }, text);
  return true;
}

const inEpic = (app: AppState, project: string, id: string) =>
  trustedEpics(app, project).some(({ epic }) => epic?.tickets.some((t) => t.ticketId === id));

// When a main-chat turn started, and the line it answered.
export interface ReplyStart {
  since: string;
  text: string;
  // The agent started: the repo was trusted then.
  ran: boolean;
  // Setup's agent step, when this turn ran it.
  setupStep?: string;
}

// Made during this turn. An older ticket (from a terminal, or from before the project was
// added) stays where it is. A ticket with no created time counts as old.
const madeSince = (t: Ticket, since: string) =>
  t.created != null && Date.parse(t.created) >= Date.parse(since);

// After a main-chat turn: a ticket made during it (no spec, not in an epic, nothing said in its
// own chat yet) moves to its own chat, which opens. An epic's tickets start from the epic.
// Tickets that cannot be read now (the plugin is starting, say): the next refresh does it.
export function handOffNewTickets(app: AppState, project: string, turn: ReplyStart): void {
  if (app.projects.get(project)?.error) {
    app.pendingHandOffs.set(project, turn);
    return;
  }
  app.pendingHandOffs.delete(project);
  const main = { project, thread: MAIN_CHAT };
  for (const t of app.projects.get(project)?.tickets ?? []) {
    if (!madeSince(t, turn.since)) continue;
    if (isEnded(t) || t.started || t.specPath || inEpic(app, project, t.id)) continue;
    const ref = { project, thread: t.id };
    if (app.deps.store.threads.read(ref).some((e) => e.kind === 'you')) continue;
    const title = t.title ?? t.id;
    startPlanning(app, project, { id: t.id, title, brief: turn.text || title, epic: null });
    const open = { kind: 'open' as const, label: 'Open ticket chat', value: t.id };
    const text = `"${title}" goes on in its own chat: its questions, spec and plan come there.`;
    addLines(app, main, [{ ...chatLineNow(app, 'progress', text), actions: [open] }]);
    app.deps.post({ type: 'focus', ref });
  }
}
