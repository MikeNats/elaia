import type { ThreadRef } from '@/shared';
import { note, workflowOf } from './record';
import { trustedNow } from './repoTrust';
import { holdForTrust, NOT_TRUSTED_TURN, offerTrust } from './trustCard';
import type { TurnOptions } from './turnOnce';
import type { AppState } from './types';

// Without its tool a project has no block rules and no tickets, so no chat of it starts an agent.
export function toolWaits(problem: string): string {
  const said = problem.trim();
  const end = /[.!?]$/.test(said) ? '' : '.';
  return `${said}${end} No chat in this project starts an agent until the tool works.`;
}

// What stands between a turn and its agent: the tool's problem, your Trust.
// True when the agent may start now.
export async function agentMayStart(
  app: AppState,
  ref: ThreadRef,
  text: string,
  opts: TurnOptions,
): Promise<boolean> {
  const problem = workflowOf(app, ref.project).problem;
  if (problem) {
    note(app, ref, 'error', toolWaits(problem));
    return false;
  }
  if (await trustedNow(app, ref.project)) return true;
  // The queue still moves on. This turn waits for your Trust.
  holdForTrust(app, ref, text, opts);
  note(app, ref, 'error', NOT_TRUSTED_TURN);
  await offerTrust(app, ref.project, true);
  return false;
}
