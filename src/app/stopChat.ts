import { threadKey, type ThreadRef } from '@/shared';
import { chatEntry, postSnapshot, record } from './record';
import type { AppState } from './types';

// This chat's turns that wait for your Trust go, so Trust runs none of them. Other chats keep
// theirs.
function dropHeld(app: AppState, ref: ThreadRef): boolean {
  const key = threadKey(ref);
  const held = app.heldForTrust.get(ref.project) ?? [];
  const kept = held.filter((turn) => threadKey(turn.ref) !== key);
  if (kept.length === held.length) return false;
  if (kept.length > 0) app.heldForTrust.set(ref.project, kept);
  else app.heldForTrust.delete(ref.project);
  return true;
}

// This chat's Builds that wait their turn go, so the Build does not run once the turn ends.
function dropQueuedBuilds(app: AppState, ref: ThreadRef): boolean {
  const key = threadKey(ref);
  const queued = app.queued.get(key) ?? [];
  const kept = queued.filter((turn) => !turn.build);
  if (kept.length === queued.length) return false;
  if (kept.length > 0) app.queued.set(key, kept);
  else app.queued.delete(key);
  return true;
}

// Your Stop. A running agent stops; a turn still starting is marked, so its agent never starts.
// Turns held for Trust go, and so do Builds waiting their turn.
export function stopChat(app: AppState, ref: ThreadRef): void {
  const builds = dropQueuedBuilds(app, ref);
  if (app.turns.stop(ref)) {
    if (builds) postSnapshot(app);
    return;
  }
  const key = threadKey(ref);
  const dropped = dropHeld(app, ref) || builds;
  const starting = app.startingTurns.has(key);
  if (!dropped && !starting) return;
  // A turn still starting says Stopped. itself when it ends: one line either way.
  if (starting) app.stopPressed.add(key);
  else record(app, ref, [chatEntry(app, 'progress', 'Stopped.')]);
  postSnapshot(app);
}

// Asked at each step before the agent starts: Stop was pressed, so the turn ends here.
export function stoppedNow(app: AppState, ref: ThreadRef): boolean {
  if (!app.stopPressed.delete(threadKey(ref))) return false;
  record(app, ref, [chatEntry(app, 'progress', 'Stopped.')]);
  return true;
}
