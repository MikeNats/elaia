import {
  readEpic,
  updateEpic,
  readEpics,
  type EpicRead,
  allMerged,
} from '@/server/store/inRepo/epics';
import type { Approval, Epic } from '@/server/store/guardrails/output/epicSchema';
import { planHash } from '@/server/store/guardrails/tools/planHash';
import { epicChat } from '@/shared';
import { note, addLines } from '@/server/features/chats/output/chatLines';
import { refresh } from '@/server/features/projects/refresh';
import { chatBusy } from '@/server/features/chats/send';
import type { AppState } from '@/server/store/inMemory';
import { linksOf, withLinks } from './links';

const PLAN_CHANGED = 'The plan changed after you last saw it. Read the new one, then approve.';

export async function approveEpic(
  app: AppState,
  project: string,
  slug: string,
  approval: Approval,
  // The hash of the plan the button stood for.
  plan: string,
): Promise<void> {
  const ref = { project, thread: epicChat(slug) };
  const epic = readEpic(project, slug).epic;
  if (!epic) return note(app, ref, 'error', `Epic "${slug}" was not found or is not valid.`);
  if (trusted(app, project, slug, epic).status !== 'proposed')
    return note(app, ref, 'progress', `Epic "${epic.title}" is already approved.`);
  // The file changed after you saw it: approve nothing, and show the plan as it is now.
  if (plan !== planHash(epic)) {
    note(app, ref, 'progress', PLAN_CHANGED);
    return refresh(app, project);
  }
  record(app, project, slug, epic, approval);
  const said = approval === 'epic' ? 'Approve whole epic' : 'Approve tickets';
  addLines(app, ref, [
    { at: app.deps.now(), kind: 'you', text: said, shown: true, source: 'chat' },
  ]);
  const how = approval === 'epic' ? 'whole epic' : 'ticket by ticket';
  const where = 'Starting the tickets that are ready.';
  note(app, ref, 'progress', `Epic "${epic.title}" approved (${how}). ${where}`);
  // Through refresh: one run per project at a time.
  await refresh(app, project);
}

// The store holds the approval; the file only shows it to people and the planner.
function record(app: AppState, project: string, slug: string, epic: Epic, approval: Approval) {
  // Pinned before the approval is saved: a new epic starts with no links, whatever its file says.
  app.deps.store.links.set(project, slug, linksOf(app, project, slug, epic));
  app.deps.store.approvals.set(project, slug, {
    approval,
    plan: planHash(epic),
    at: app.deps.now(),
  });
  updateEpic(project, slug, (e) => ({ ...e, status: 'approved', approval }));
}

// On the loop: a cut epic is approved as a whole, with no button, once its chat has stopped
// writing it. A plan that changes later is approved again. Runs inside a refresh: no new one.
export function approveOnTheLoop(app: AppState, project: string): void {
  for (const { slug, epic } of trustedEpics(app, project)) {
    if (!epic || epic.status !== 'proposed' || epic.tickets.length === 0) continue;
    const ref = { project, thread: epicChat(slug) };
    if (chatBusy(app, ref)) continue;
    record(app, project, slug, epic, 'epic');
    note(
      app,
      ref,
      'progress',
      `Epic "${epic.title}" starts by itself: this project is on the loop.`,
    );
  }
}

// The file says what to build; only Elaia's store says you approved it and which tickets it made.
// A status, approval, ticketId or state written into epic.json by hand, agent or commit counts for nothing.
export function trusted(app: AppState, project: string, slug: string, file: Epic): Epic {
  const epic = withLinks(file, linksOf(app, project, slug, file));
  const saved = app.deps.store.approvals.get(project, slug);
  if (!saved || saved.plan !== planHash(epic))
    return { ...epic, status: 'proposed', approval: null };
  return { ...epic, status: allMerged(epic) ? 'done' : 'approved', approval: saved.approval };
}

// You approved this epic once, and its plan changed since.
export function changedSinceApproved(
  app: AppState,
  project: string,
  slug: string,
  epic: Epic,
): boolean {
  const saved = app.deps.store.approvals.get(project, slug);
  return saved !== null && saved.plan !== planHash(epic);
}

const trustedRead = (app: AppState, project: string, read: EpicRead): EpicRead =>
  read.epic ? { ...read, epic: trusted(app, project, read.slug, read.epic) } : read;

export const trustedEpics = (app: AppState, project: string): EpicRead[] =>
  readEpics(project).map((read) => trustedRead(app, project, read));

export const trustedEpic = (app: AppState, project: string, slug: string): Epic | null =>
  trustedRead(app, project, readEpic(project, slug)).epic;
