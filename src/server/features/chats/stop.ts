import { chatKey, type ChatRef } from '@/shared';
import { chatLineNow, postScreenState, addLines } from './addLines';
import type { AppState } from '../../store/types';

// This chat's Builds that wait their turn go, so the Build does not run once the turn ends.
function dropQueuedBuilds(app: AppState, ref: ChatRef): boolean {
  const key = chatKey(ref);
  const queued = app.queued.get(key) ?? [];
  const kept = queued.filter((turn) => !turn.build);
  if (kept.length === queued.length) return false;
  if (kept.length > 0) app.queued.set(key, kept);
  else app.queued.delete(key);
  return true;
}

// Your Stop. A running agent stops; a turn still starting is marked, so its agent never starts.
// Builds waiting their turn go.
export function stopChat(app: AppState, ref: ChatRef): void {
  const builds = dropQueuedBuilds(app, ref);
  if (app.turns.stop(ref)) {
    if (builds) postScreenState(app);
    return;
  }
  const key = chatKey(ref);
  const starting = app.startingTurns.has(key);
  if (!builds && !starting) return;
  // A turn still starting says Stopped. itself when it ends: one line either way.
  if (starting) app.stopPressed.add(key);
  else addLines(app, ref, [chatLineNow(app, 'progress', 'Stopped.')]);
  postScreenState(app);
}

// Asked at each step before the agent starts: Stop was pressed, so the turn ends here.
export function stoppedNow(app: AppState, ref: ChatRef): boolean {
  if (!app.stopPressed.delete(chatKey(ref))) return false;
  addLines(app, ref, [chatLineNow(app, 'progress', 'Stopped.')]);
  return true;
}
