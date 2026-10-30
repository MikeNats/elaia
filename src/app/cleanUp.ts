import { PROJECT_THREAD, sameRef, threadKey, type EntryAction, type ThreadRef } from '@/shared';
import { forgetChat } from '@/store';
import { markWhere } from './cards';
import { stopInspect } from './inspectWatch';
import { keepNow } from './keep';
import { note, postSnapshot } from './record';
import type { AppState } from './types';

// Buttons that act on one ticket, named by its id.
const FOR_TICKET = new Set<EntryAction['kind']>(['start', 'push', 'merge', 'close', 'cancel']);

// What this window holds for the chat goes too. A turn held for Trust would run into a closed
// ticket.
function forgetHere(app: AppState, ref: ThreadRef): void {
  const key = threadKey(ref);
  clearTimeout(app.keeping.get(key)?.timer);
  app.keeping.delete(key);
  app.attention.delete(key);
  app.known.delete(key);
  app.modelNames.delete(key);
  app.opened.delete(key);
  app.pressing.delete(key);
  app.oldCardsLeft.delete(key);
  stopInspect(app, ref);
  const held = app.heldForTrust.get(ref.project);
  if (held)
    app.heldForTrust.set(
      ref.project,
      held.filter((t) => !sameRef(t.ref, ref)),
    );
  app.trustChats.get(ref.project)?.delete(ref.thread);
}

// A card in another chat of the project with a button for this ticket no longer fits: it goes.
function dropTicketCards(app: AppState, ref: ThreadRef): void {
  const forIt = (a: EntryAction) =>
    a.thread === ref.thread || (FOR_TICKET.has(a.kind) && a.value === ref.thread);
  for (const thread of app.deps.store.threads.list(ref.project)) {
    if (thread === ref.thread) continue;
    markWhere(app, { project: ref.project, thread }, (e) => e.actions?.some(forIt) ?? false, true);
  }
}

// All that goes for the chat, in this window and on disk. Each part is safe to run again.
function forgetAll(app: AppState, ref: ThreadRef): boolean {
  try {
    forgetHere(app, ref);
    dropTicketCards(app, ref);
    forgetChat(app.deps.store, ref);
    return true;
  } catch {
    // Core keeps no log outside the chats: the plain line in the main chat is what shows.
    return false;
  }
}

// Your Close went through: the chat goes into the repo first; only if that worked do Elaia's
// own copies go. Only the leader window cleans up; the tool's files are never touched.
export function cleanUpClosed(app: AppState, ref: ThreadRef, title: string): void {
  if (!app.deps.isLeader()) return;
  const main = { project: ref.project, thread: PROJECT_THREAD };
  if (!keepNow(app, ref)) {
    const why = `"${title}" is closed. Its chat could not be written into the repo, so Elaia kept its own copy.`;
    return note(app, main, 'error', why);
  }
  // A failing disk gets one more try, right away. The ticket is closed either way, so a failure
  // is said here, never as a failed Close.
  if (!forgetAll(app, ref) && !forgetAll(app, ref)) {
    const why = `"${title}" is closed. Elaia could not remove all its own copies of its chat. They only take disk space: nothing else is needed.`;
    note(app, main, 'error', why);
  }
  postSnapshot(app);
}
