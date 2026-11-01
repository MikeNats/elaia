import { chatKey, type ChatRef } from '@/shared';
import { chatLineNow, postScreenState, addLines } from './addLines';
import type { AppState } from '../../store/types';

// Your Stop. A running agent stops; a turn still starting is marked, so its agent never starts.
// Turns waiting behind it still run.
export function stopChat(app: AppState, ref: ChatRef): void {
  if (app.turns.stop(ref)) return;
  const key = chatKey(ref);
  if (!app.startingTurns.has(key)) return;
  // A turn still starting says Stopped. itself when it ends: one line either way.
  app.stopPressed.add(key);
  postScreenState(app);
}

// Asked at each step before the agent starts: Stop was pressed, so the turn ends here.
export function stoppedNow(app: AppState, ref: ChatRef): boolean {
  if (!app.stopPressed.delete(chatKey(ref))) return false;
  addLines(app, ref, [chatLineNow(app, 'progress', 'Stopped.')]);
  return true;
}
