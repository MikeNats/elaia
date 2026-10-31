import { planHash, readEpic, updateEpic, type Approval } from '@/server/store/epics';
import { epicChat } from '@/shared';
import { dropCards } from '../cards/line';
import { cutCard } from './card';
import { trusted } from './approved';
import { note, addLines } from '../chats/addLines';
import { refresh } from '../projects/refresh';
import type { AppState } from '../../store/types';

const PLAN_CHANGED = 'The plan changed after that card was made. Read the new one, then approve.';

export async function approveEpic(
  app: AppState,
  project: string,
  slug: string,
  approval: Approval,
  // The hash of the plan the card showed. None on a card from before it was kept.
  plan?: string,
): Promise<void> {
  const ref = { project, thread: epicChat(slug) };
  const epic = readEpic(project, slug).epic;
  if (!epic) return note(app, ref, 'error', `Epic "${slug}" was not found or is not valid.`);
  if (trusted(app, project, slug, epic).status !== 'proposed')
    return note(app, ref, 'progress', `Epic "${epic.title}" is already approved.`);
  // The file changed after the card was made: approve nothing, show the plan as it is now.
  if (plan !== undefined && plan !== planHash(epic)) {
    dropCards(app, ref, ['approve-epic']);
    note(app, ref, 'progress', PLAN_CHANGED);
    return addLines(app, ref, [cutCard(app, project, slug, epic)]);
  }
  // The store holds the approval; the file only shows it to people and the planner.
  app.deps.store.approvals.set(project, slug, {
    approval,
    plan: planHash(epic),
    at: app.deps.now(),
  });
  updateEpic(project, slug, (e) => ({ ...e, status: 'approved', approval }));
  const said = approval === 'epic' ? 'Approve: whole epic' : 'Approve: ticket by ticket';
  addLines(app, ref, [
    { at: app.deps.now(), kind: 'you', text: said, shown: true, source: 'chat' },
  ]);
  const how = approval === 'epic' ? 'whole epic' : 'ticket by ticket';
  const where = app.deps.isLeader()
    ? 'Starting the tickets that are ready.'
    : 'Your other Elaia window starts the tickets that are ready, within a minute.';
  note(app, ref, 'progress', `Epic "${epic.title}" approved (${how}). ${where}`);
  // Through refresh: one run per project at a time, and only in the window that runs epics.
  await refresh(app, project);
}
