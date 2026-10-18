import { threadKey, type ThreadRef } from '@/shared';
import { chatEntry, postSnapshot, record } from './record';
import type { AppState } from './types';

// Your Stop. A running agent stops. A turn still starting (trust, the plugin) is marked: its
// agent never starts, and the chat stops showing busy at once.
export function stopChat(app: AppState, ref: ThreadRef): void {
  if (app.turns.stop(ref)) return;
  const key = threadKey(ref);
  if (!app.startingTurns.has(key)) return;
  app.stopPressed.add(key);
  postSnapshot(app);
}

// Asked at each step before the agent starts: Stop was pressed, so the turn ends here.
export function stoppedNow(app: AppState, ref: ThreadRef): boolean {
  if (!app.stopPressed.delete(threadKey(ref))) return false;
  record(app, ref, [chatEntry(app, 'progress', 'Stopped.')]);
  return true;
}
