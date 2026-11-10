import path from 'node:path';
import { readFileSync, statSync } from 'node:fs';
import { isEnded, isProjectChat, MAIN_CHAT, type Ticket, type ChatRef } from '@/shared';
import type { TicketBrief } from '@/server/services/workflow/pluginCalls';
import { chatReply } from '@/server/features/chats/chatTurn';
import { trustedEpics } from '@/server/features/epics/guardrails/tools/approval';
import {
  chatLineNow,
  messageOf,
  note,
  addLines,
  youLine,
} from '@/server/features/chats/output/chatLines';
import { workflowOf } from '@/server/features/setup/projectTool';
import { ticketOf, type AppState } from '@/server/store/inMemory';
import { refresh } from '@/server/features/projects/refresh';

const PLAN_IT = 'Plan this ticket with me';

// A ticket's own chat plans it with you: Elaia starts that turn, the questions come there.
// `shown`: the line the chat shows for it (your own words, when you wrote first).
export function startTicketPlan(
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
  const t = ticketOf(app, ref);
  if (!t || isEnded(t) || t.started || t.specPath || inEpic(app, ref.project, t.id)) return false;
  if (app.deps.store.threads.read(ref).some((e) => e.kind === 'you')) return false;
  const title = t.title ?? t.id;
  startTicketPlan(app, ref.project, { id: t.id, title, brief: text, epic: null }, text);
  return true;
}

const inEpic = (app: AppState, project: string, id: string) =>
  trustedEpics(app, project).some(({ epic }) => epic?.tickets.some((t) => t.ticketId === id));

// When a main-chat turn started, and your words it answered (with any typed in while it ran).
export interface ReplyStart {
  since: string;
  text: string;
  // The chat that made the ticket, when it is not the main chat.
  from?: string;
}

// Made during this turn. An older ticket (from a terminal, or from before the project was
// added) stays where it is. A ticket with no created time counts as old.
const madeSince = (t: Ticket, since: string) =>
  t.created != null && Date.parse(t.created) >= Date.parse(since);

// After a main-chat turn: a new ticket (no spec, no epic, nothing said in its chat) moves to its
// own chat, which opens. Tickets that cannot be read now wait for the next refresh.
export function handOffNewTickets(app: AppState, project: string, turn: ReplyStart): void {
  if (app.projects.get(project)?.error) {
    app.pendingHandOffs.set(project, turn);
    return;
  }
  app.pendingHandOffs.delete(project);
  const chat = { project, thread: turn.from ?? MAIN_CHAT };
  for (const t of app.projects.get(project)?.tickets ?? []) {
    if (!madeSince(t, turn.since)) continue;
    if (isEnded(t) || t.started || t.specPath || inEpic(app, project, t.id)) continue;
    const ref = { project, thread: t.id };
    if (app.deps.store.threads.read(ref).some((e) => e.kind === 'you')) continue;
    const title = t.title ?? t.id;
    startTicketPlan(app, project, { id: t.id, title, brief: turn.text || title, epic: null });
    const open = { kind: 'open' as const, label: 'Open ticket chat', value: t.id };
    const text = app.projects.get(project)?.onTheLoop
      ? `"${title}" goes on in its own chat: its spec and plan come there, then it builds by itself.`
      : `"${title}" goes on in its own chat: its questions, spec and plan come there.`;
    addLines(app, chat, [{ ...chatLineNow(app, 'progress', text), actions: [open] }]);
    app.deps.post({ type: 'focus', ref });
  }
}

// When a ticket's plan was last written: a file with something in it. Null while there is none.
function planTime(file: string): number | null {
  try {
    const stat = statSync(file);
    return stat.isFile() && stat.size > 0 ? stat.mtimeMs : null;
  } catch {
    return null;
  }
}

// A ticket's written plan: its file in the project, when it was written, its goal and tasks.
export interface Plan {
  file: string;
  at: number;
  facts: string[];
}

// The plan's goal and how many tasks it has: a **Goal:** line and ## Task headings.
function planFacts(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const goal = /^\*\*Goal:\*\*\s*(.+)$/m.exec(text)?.[1]?.trim();
  const tasks = (text.match(/^## Task\b/gm) ?? []).length;
  return [
    ...(goal ? [`Goal: ${goal}`] : []),
    ...(tasks > 0 ? [`${tasks} task${tasks === 1 ? '' : 's'}`] : []),
  ];
}

// Every ticket is planned in its own chat. `auto`: once its plan is written it builds by itself,
// because its epic was approved as a whole, or the project is on the loop.
export function plannerOf(
  app: AppState,
  project: string,
  id: string,
): { ref: ChatRef; auto: boolean } {
  const ref = { project, thread: id };
  if (app.projects.get(project)?.onTheLoop) return { ref, auto: true };
  for (const { epic } of trustedEpics(app, project)) {
    if (epic?.tickets.some((t) => t.ticketId === id))
      return { ref, auto: epic.status === 'approved' && epic.approval === 'epic' };
  }
  return { ref, auto: false };
}

// The ticket's plan, once a file with something in it is there. Null: none yet.
export function planOf(app: AppState, project: string, t: Ticket): Plan | null {
  const file = workflowOf(app, project).planFile(t.id);
  const full = path.join(project, file);
  const at = planTime(full);
  return at === null ? null : { file, at, facts: planFacts(full) };
}

// After a chat turn: pick up what the agent changed. A ticket the main chat just made is planned
// in its own chat, not here.
export async function afterReply(app: AppState, ref: ChatRef, turn: ReplyStart): Promise<void> {
  await refresh(app, ref.project);
  if (isProjectChat(ref.thread)) handOffNewTickets(app, ref.project, { ...turn, from: ref.thread });
}
