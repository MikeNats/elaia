import { updateEpic } from '@/server/store/inRepo/epics';
import { allMerged, readyToStart, waitingOnCancelled } from '@/server/store/inRepo/epicTickets';
import type { Epic, EpicTicket } from '@/server/store/guardrails/output/epicSchema';
import type { SavedLinks } from '@/server/store/saved/projects';
import { epicChat, isEnded, type Ticket } from '@/shared';
import { note, messageOf } from '@/server/features/chats/output/chatLines';
import { workflowOf } from '@/server/features/setup/projectTool';
import { running } from '@/server/features/chats/running/busy';
import { planOf, plannerOf, startTicketPlan } from '@/server/features/tickets/plan/planTicket';
import { startTicket } from '@/server/features/tickets/build/build';
import type { AppState, Uses } from '@/server/store/inMemory';
import type { TicketBrief } from '@/server/services/workflow/pluginShapes';
import { trustedEpic, trustedEpics } from '@/server/store/guardrails/tools/trustedEpics';
import { linksOf, lostTickets, saveLink, showLinks } from '@/server/store/guardrails/tools/links';

// A started ticket that left the open list was closed: merged, or cancelled. Read from the
// store, so a ticket whose key left the plan is still followed.
async function settle(
  app: AppState,
  project: string,
  slug: string,
  links: SavedLinks,
  open: Set<string>,
): Promise<void> {
  for (const [key, { ticketId, state }] of Object.entries(links)) {
    if (state !== 'started' || open.has(ticketId)) continue;
    const view = await workflowOf(app, project)
      .ticket(project, ticketId)
      .catch(() => null);
    if (view && isEnded(view))
      saveLink(app, project, slug, key, {
        ticketId,
        state: view.stage === 'cancelled' ? 'cancelled' : 'merged',
      });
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

const lostLine = (title: string, ids: string[]) =>
  `Epic "${title}" starts no new ticket: ${ids.join(', ')} is still open, but its key left the plan. Put the key back in the plan, or cancel that ticket.`;

// STORY: move every approved epic on: note merged tickets, make the ones now free to start.
// Runs only inside a refresh, so one project never has two runs at once.
export async function runEpics(app: AppState, project: string, open: Set<string>): Promise<void> {
  // 1. A tool that cannot run alone holds every epic, and each says so once.
  const blocked = await workflowOf(app, project).cannotRunAlone(project);
  for (const { slug, epic } of trustedEpics(app, project)) {
    if (!epic || epic.status !== 'approved') continue;
    if (blocked) sayOnce(app, project, slug, `Epic "${epic.title}" is waiting: ${blocked}`);
    // 2. Else each approved epic moves on by itself.
    else await moveEpicOn(app, project, slug, epic, open);
  }
}

// One approved epic, one step on.
async function moveEpicOn(
  app: AppState,
  project: string,
  slug: string,
  epic: Epic,
  open: Set<string>,
) {
  // 1. The file's ticket links come back, and tickets that left the open list are noted as ended.
  showLinks(app, project, slug);
  await settle(app, project, slug, linksOf(app, project, slug, epic), open);
  // 2. The tickets now free to start, start. Not when a rewritten plan dropped a started
  // ticket's key: starting the rest could build it twice.
  const now = trustedEpic(app, project, slug) ?? epic;
  const lost = lostTickets(now, linksOf(app, project, slug, now));
  if (lost.length > 0) sayOnce(app, project, slug, lostLine(now.title, lost));
  else await startTickets(app, project, slug, readyToStart(now));
  // 3. A cancelled ticket never merges: the tickets waiting on it stay put, and you are told once.
  const last = trustedEpic(app, project, slug);
  for (const { cancelled, waiting } of waitingOnCancelled(last ?? epic))
    sayOnce(app, project, slug, cancelledLine(cancelled, waiting));
  // 4. Every ticket merged: the epic is done.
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
    void startTicket(app, ref);
  }
}

// Still free to start, read from the file right now: a ticket started a moment ago must not start twice.
const stillReady = (app: Uses<'deps'>, project: string, slug: string, key: string) => {
  const epic = trustedEpic(app, project, slug);
  return epic && readyToStart(epic).some((t) => t.key === key) ? epic : null;
};

// Makes the tickets in the tool and records them in the epic. Then each ticket's own chat plans
// it with you, all at the same time; when a plan is written, its Build button shows there.
export async function startTickets(
  app: AppState,
  project: string,
  slug: string,
  ready: EpicTicket[],
): Promise<void> {
  const workflow = workflowOf(app, project);
  const ref = { project, thread: epicChat(slug) };
  const made: TicketBrief[] = [];
  for (const t of ready) {
    const key = `${project}::${slug}::${t.key}`;
    if (app.starting.has(key)) continue;
    const epic = stillReady(app, project, slug, t.key);
    if (!epic) continue;
    app.starting.add(key);
    try {
      const id = await workflow.create(project, t.title);
      saveLink(app, project, slug, t.key, { ticketId: id, state: 'started' });
      made.push({
        id,
        title: t.title,
        brief: t.brief,
        epic: {
          title: epic.title,
          file: `docs/elaia/epics/${slug}/epic.json`,
          sources: epic.sources,
        },
      });
    } catch (err) {
      // Tried again on every refresh, but said once: the same failure is not news each minute.
      sayOnce(app, project, slug, `Could not create "${t.title}": ${messageOf(err)}`);
    } finally {
      app.starting.delete(key);
    }
  }
  if (made.length === 0) return;
  const names = made.map((t) => t.title).join(', ');
  const where = made.length === 1 ? 'its own chat' : 'their own chats, all at once';
  note(app, ref, 'progress', `Created ${names}. They are planned in ${where}.`);
  for (const ticket of made) startTicketPlan(app, project, ticket);
}
