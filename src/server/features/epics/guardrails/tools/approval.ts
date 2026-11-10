import { readEpic, updateEpic } from '@/server/store/inRepo/epics';
import { trusted, trustedEpics } from '@/server/store/guardrails/tools/trustedEpics';
import type { Approval, Epic } from '@/server/store/guardrails/output/epicSchema';
import { planHash } from '@/server/store/guardrails/tools/planHash';
import { epicChat } from '@/shared';
import { note, addLines } from '@/server/features/chats/output/chatLines';
import { chatBusy } from '@/server/features/chats/running/busy';
import type { AppState, Uses } from '@/server/store/inMemory';
import { linksOf } from '@/server/store/guardrails/tools/links';

const PLAN_CHANGED = 'The plan changed after you last saw it. Read the new one, then approve.';

// STORY: you press Approve whole epic, or Approve tickets.
export async function approveEpic(
  app: AppState,
  project: string,
  slug: string,
  approval: Approval,
  // The hash of the plan the button stood for.
  plan: string,
): Promise<void> {
  const ref = { project, thread: epicChat(slug) };
  // 1. The epic must be readable, and not approved yet.
  const epic = readEpic(project, slug).epic;
  if (!epic) return note(app, ref, 'error', `Epic "${slug}" was not found or is not valid.`);
  if (trusted(app, project, slug, epic).status !== 'proposed')
    return note(app, ref, 'progress', `Epic "${epic.title}" is already approved.`);
  // 2. The file changed after you saw it: approve nothing, and show the plan as it is now.
  if (plan !== planHash(epic)) {
    note(app, ref, 'progress', PLAN_CHANGED);
    return app.hooks.refresh(project);
  }
  // 3. Save the approval in Elaia's store, and say it in the epic's chat.
  record(app, project, slug, epic, approval);
  const said = approval === 'epic' ? 'Approve whole epic' : 'Approve tickets';
  addLines(app, ref, [
    { at: app.deps.now(), kind: 'you', text: said, shown: true, source: 'chat' },
  ]);
  const how = approval === 'epic' ? 'whole epic' : 'ticket by ticket';
  const where = 'Starting the tickets that are ready.';
  note(app, ref, 'progress', `Epic "${epic.title}" approved (${how}). ${where}`);
  // 4. The tickets that are ready start, through refresh: one run per project at a time.
  await app.hooks.refresh(project);
}

// The store holds the approval; the file only shows it to people and the planner.
function record(app: Uses<'deps'>, project: string, slug: string, epic: Epic, approval: Approval) {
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
