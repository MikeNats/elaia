import { chatKey, type ChatRef } from '@/shared';
import type { AppState, QueuedReply } from '@/server/store/inMemory';
import type { ReplyOptions } from '../chatTurn';
import { addLines, chatLineNow, note, youLine } from '../output/chatLines';
import { postScreenState } from '../output/screen';
import { chatBusy } from './busy';

// You wrote, or Elaia started a turn, while the chat was busy. Its line shows at once and
// waits; it goes to the agent, in order, as soon as the running turn ends.
export function queueIfBusy(app: AppState, ref: ChatRef, turn: Omit<QueuedReply, 'ref'>): boolean {
  const key = chatKey(ref);
  // Busy: then this one waits too, in order.
  if (!chatBusy(app, ref)) {
    // This one goes now: the chat counts as busy from this moment, not once its agent runs.
    app.startingTurns.add(key);
    return false;
  }
  app.queued.set(key, [...(app.queued.get(key) ?? []), { ...turn, ref }]);
  // A turn Elaia starts itself has no line of yours. An empty one would also clear the dot.
  if (turn.text) addLines(app, ref, [youLine(app, turn.text, turn.photos)]);
  postScreenState(app);
  return true;
}

// A turn that waited for a busy chat: its line is shown already; it keeps its photos.
export const waited = (turn: QueuedReply): ReplyOptions => ({
  prompt: turn.prompt,
  commitNow: turn.commitNow,
  takesWords: turn.takesWords,
  push: turn.push,
  queued: true,
  photos: turn.photos,
});

// The next waiting turn, taken off the queue.
export function takeQueued(app: AppState, ref: ChatRef): QueuedReply | null {
  const key = chatKey(ref);
  const [next, ...rest] = app.queued.get(key) ?? [];
  if (rest.length > 0) app.queued.set(key, rest);
  else app.queued.delete(key);
  // The count on screen goes down at once, even when this turn cannot run.
  if (next) postScreenState(app);
  return next ?? null;
}

const NOT_SENT = 'Not sent: Elaia closed before it ran. Send it again.';

// VS Code is closing: every waiting turn is dropped, and its chat says so once.
export function dropQueued(app: AppState): void {
  for (const [first] of app.queued.values()) if (first) note(app, first.ref, 'error', NOT_SENT);
  app.queued.clear();
}

// STORY: your Stop. A running agent stops; a turn still starting is marked, so its agent never
// starts. Turns waiting behind it still run.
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
