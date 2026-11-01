import {
  allMerged,
  readyToStart,
  updateEpic,
  waitingOnCancelled,
  type Epic,
  type EpicTicket,
} from '@/server/store/epics';
import { epicChat, isEnded, type Ticket } from '@/shared';
import { startTickets, withTicket } from './start';
import { trustedEpic, trustedEpics } from './approved';
import { note, workflowOf } from '../chats/addLines';
import { running } from '../chats/send/queue';
import { planOf, plannerOf } from '../tickets/plan/written';
import { startTicket } from '../tickets/start';
import type { AppState } from '../../store/types';

// A started ticket that left the open list was closed: merged, or cancelled.
async function settle(
  app: AppState,
  project: string,
  slug: string,
  epic: Epic,
  open: Set<string>,
): Promise<void> {
  for (const t of epic.tickets) {
    if (t.state !== 'started' || !t.ticketId || open.has(t.ticketId)) continue;
    const view = await workflowOf(app, project)
      .ticket(project, t.ticketId)
      .catch(() => null);
    if (view && isEnded(view))
      updateEpic(project, slug, (e) =>
        withTicket(e, t.key, { state: view.stage === 'cancelled' ? 'cancelled' : 'merged' }),
      );
  }
}

// A blocked epic is checked on every refresh; say why once, not every minute.
function sayOnce(app: AppState, project: string, slug: string, text: string): void {
  const ref = { project, thread: epicChat(slug) };
  if (app.deps.store.threads.read(ref).some((e) => e.text === text)) return;
  note(app, ref, 'error', text);
}

// One line per cancelled ticket that others wait on: they never start on their own.
function cancelledLine(cancelled: EpicTicket, waiting: EpicTicket[]): string {
  const names = waiting.map((t) => `"${t.title}"`);
  const many = names.length > 1;
  const who = many
    ? `${names.slice(0, -1).join(', ')} and ${names.slice(-1).join('')}`
    : names.join('');
  const wait = many ? 'wait' : 'waits';
  const stays = many ? 'They do not start on their own' : 'It does not start on its own';
  return `${who} ${wait} on "${cancelled.title}", which was cancelled. ${stays}: change the plan here to go on.`;
}

// Moves every approved epic on: notes merged tickets, makes the ones now free to start.
// Runs only inside a refresh, so one project never has two runs at once.
export async function runEpics(app: AppState, project: string, open: Set<string>): Promise<void> {
  const blocked = await workflowOf(app, project).cannotRunAlone(project);
  for (const read of trustedEpics(app, project)) {
    if (!read.epic || read.epic.status !== 'approved') continue;
    const { slug } = read;
    if (blocked) {
      sayOnce(app, project, slug, `Epic "${read.epic.title}" is waiting: ${blocked}`);
      continue;
    }
    await settle(app, project, slug, read.epic, open);
    await startTickets(
      app,
      project,
      slug,
      readyToStart(trustedEpic(app, project, slug) ?? read.epic),
    );
    const last = trustedEpic(app, project, slug);
    // A cancelled ticket never merges: the tickets waiting on it stay put, and you are told once.
    for (const { cancelled, waiting } of waitingOnCancelled(last ?? read.epic))
      sayOnce(app, project, slug, cancelledLine(cancelled, waiting));
    if (last && allMerged(last)) {
      updateEpic(project, slug, (e) => ({ ...e, status: 'done' }));
      note(
        app,
        { project, thread: epicChat(slug) },
        'progress',
        `Epic "${last.title}" is done: every ticket is merged.`,
      );
    }
  }
}

// An epic you approved as a whole: a written plan builds by itself, once per plan time. A start
// that failed is not tried again: the chat says why, and its Build button shows.
export function buildApproved(app: AppState, project: string, tickets: Ticket[]): void {
  for (const t of tickets) {
    const ref = { project, thread: t.id };
    if (isEnded(t) || t.working || t.started || !t.specPath || running(app, ref)) continue;
    const plan = planOf(app, project, t);
    if (!plan || !plannerOf(app, project, t.id).auto) continue;
    const key = `${project}::${t.id}::${plan.at}`;
    if (app.autoStarted.has(key)) continue;
    app.autoStarted.add(key);
    void startTicket(app, project, t.id, ref);
  }
}
