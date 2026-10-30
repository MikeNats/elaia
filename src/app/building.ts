import { threadKey, type Stage, type ThreadRef } from '@/shared';
import type { AppState } from './types';

// Stages where a Build has nothing left to do.
export const BUILT: ReadonlySet<Stage> = new Set(['ready', 'pushed', 'closed', 'cancelled']);

// Stages of a started ticket that Build again may go on from.
export const BUILD_AGAIN: ReadonlySet<Stage> = new Set([
  'planned',
  'building',
  'checking',
  'reviewing',
  'testing',
]);

// Marks a ticket's Build from the press until its turn starts or waits in line. From then on
// `building`, the queue or the Trust wait shows it.
export const buildKey = (project: string, id: string) => `${project}::run::${id}`;

// A Build is on in this ticket's chat: just pressed, waiting its turn or your Trust, or running.
export function buildOn(app: AppState, ref: ThreadRef): boolean {
  const key = threadKey(ref);
  const isBuild = (turn: { ref: ThreadRef; build?: boolean }) =>
    turn.build === true && threadKey(turn.ref) === key;
  return (
    app.starting.has(buildKey(ref.project, ref.thread)) ||
    app.building.has(key) ||
    (app.queued.get(key) ?? []).some(isBuild) ||
    (app.heldForTrust.get(ref.project) ?? []).some(isBuild)
  );
}

// A Build pressed while another VS Code window runs this chat.
export const BUILD_ELSEWHERE =
  "This ticket's chat is busy in another VS Code window. Wait for it there, then build.";
