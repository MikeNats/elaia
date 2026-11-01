import { chatKey, type ChatRef } from '@/shared';
import { note, postScreenState, addLines, youLine } from '../addLines';
import type { ReplyOptions } from '../reply/replyOnce';
import type { AppState, QueuedReply } from '../../../store/types';

// The chat answers: a turn runs, starts, or others wait their turn.
export function chatBusy(app: AppState, ref: ChatRef): boolean {
  const key = chatKey(ref);
  return app.turns.isBusy(ref) || app.startingTurns.has(key) || app.queued.has(key);
}

// Marks a ticket's pressed step (Build, Create the PR) from the press until its turn runs or
// waits in line.
export const stepKey = (project: string, id: string) => `${project}::run::${id}`;

// Something runs for this chat now: a turn, one waiting its turn, a pressed step on its way, or
// its Close or Cancel. The refresh after a turn is not in it.
export function running(app: AppState, ref: ChatRef): boolean {
  const key = chatKey(ref);
  return (
    app.turns.isBusy(ref) ||
    app.queued.has(key) ||
    app.starting.has(stepKey(ref.project, ref.thread)) ||
    app.runningTurns.has(key) ||
    app.ending.has(key)
  );
}

// The ticket's Close or Cancel runs now, or null: no agent starts in it.
export function endingWhy(app: AppState, ref: ChatRef): string | null {
  const how = app.ending.get(chatKey(ref));
  if (!how) return null;
  return `This ticket is being ${how === 'close' ? 'closed' : 'cancelled'}. Wait for it to finish.`;
}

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

export function queuedView(app: AppState): Record<string, number> {
  return Object.fromEntries([...app.queued].map(([key, list]) => [key, list.length]));
}
