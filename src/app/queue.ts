import { threadKey, type ThreadRef } from '@/shared';
import { note, postSnapshot, record, youEntry } from './record';
import type { TurnOptions } from './turnOnce';
import type { AppState, QueuedTurn } from './types';

// The chat answers in this window: a turn runs, starts, hands over, or others wait their turn.
export function chatBusy(app: AppState, ref: ThreadRef): boolean {
  const key = threadKey(ref);
  return (
    app.turns.isBusy(ref) ||
    app.startingTurns.has(key) ||
    app.handingOver.has(key) ||
    app.queued.has(key)
  );
}

// The ticket's Close or Cancel runs in this window now, or null: no agent starts in it.
export function endingWhy(app: AppState, ref: ThreadRef): string | null {
  const how = app.ending.get(threadKey(ref));
  if (!how) return null;
  return `This ticket is being ${how === 'close' ? 'closed' : 'cancelled'}. Wait for it to finish.`;
}

// You wrote, or Elaia started a turn, while the chat was busy. Its line shows at once and
// waits; it goes to the agent, in order, as soon as the running turn ends.
export function queueIfBusy(
  app: AppState,
  ref: ThreadRef,
  turn: Omit<QueuedTurn, 'ref'>,
  // False for a turn whose line is in the thread already (one that waited for your Trust).
  show = true,
): boolean {
  const key = threadKey(ref);
  // Busy: then this one waits too, in order.
  if (!chatBusy(app, ref)) {
    // This one goes now: the chat counts as busy from this moment, not once its agent runs.
    app.startingTurns.add(key);
    return false;
  }
  app.queued.set(key, [...(app.queued.get(key) ?? []), { ...turn, ref }]);
  // A turn Elaia starts itself has no line of yours. An empty one would also clear the dot.
  if (show && turn.text) record(app, ref, [youEntry(app, turn.text, turn.photos)]);
  postSnapshot(app);
  return true;
}

// A turn that waited (busy chat, or Trust): its line is shown already; it keeps its photos.
export const waited = (turn: QueuedTurn): TurnOptions => ({
  prompt: turn.prompt,
  push: turn.push,
  commitNow: turn.commitNow,
  build: turn.build,
  queued: true,
  photos: turn.photos,
  setupStep: turn.setupStep,
});

// The next waiting turn, taken off the queue.
export function takeQueued(app: AppState, ref: ThreadRef): QueuedTurn | null {
  const key = threadKey(ref);
  const [next, ...rest] = app.queued.get(key) ?? [];
  if (rest.length > 0) app.queued.set(key, rest);
  else app.queued.delete(key);
  // The count on screen goes down at once, even when this turn cannot run.
  if (next) postSnapshot(app);
  return next ?? null;
}

const NOT_SENT = 'Not sent: Elaia closed before it ran. Send it again.';

// VS Code is closing: every waiting turn is dropped, and its chat says so once.
export function dropQueued(app: AppState): void {
  for (const [first] of app.queued.values()) if (first) note(app, first.ref, 'error', NOT_SENT);
  app.queued.clear();
}

export function queuedView(app: AppState): Record<string, number> {
  return Object.fromEntries([...app.queued].map(([key, list]) => [key, list.length]));
}
