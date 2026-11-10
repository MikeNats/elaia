import { chatKey, type ChatRef } from '@/shared';
import type { AppState, Uses } from '@/server/store/inMemory';

// The chat answers: a turn runs, starts, or others wait their turn.
export function chatBusy(app: Uses<'queued' | 'startingTurns' | 'turns'>, ref: ChatRef): boolean {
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
