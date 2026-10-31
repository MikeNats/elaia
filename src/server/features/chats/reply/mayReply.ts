import type { ChatRef } from '@/shared';
import { note, workflowOf } from '../addLines';
import { trustedNow } from '../../setup/trust/whatCanRun';
import { stoppedNow } from '../stop';
import { pluginFailed, toolReady, waitsForTool } from '../../setup/projectTool';
import { holdForTrust, NOT_TRUSTED_TURN, offerTrust } from '../../setup/trust/card';
import type { ReplyOptions } from './replyOnce';
import type { AppState } from '../../../store/types';

const PICK_FIRST = "Pick this project's workflow tool in the main chat first.";
const TYPE_AGAIN = 'Type its plugin command again in the main chat, or pick another tool.';

// Without its tool a project has no block rules and no tickets, so no chat of it starts an agent.
export function toolWaits(problem: string, then = ''): string {
  const said = problem.trim();
  const end = /[.!?]$/.test(said) ? '' : '.';
  const next = then ? ` ${then}` : '';
  return `${said}${end} No chat in this project starts an agent until the tool works.${next}`;
}

// Why no agent may start for this project's tool, or null when it may.
function toolStops(app: AppState, project: string): string | null {
  const problem = workflowOf(app, project).problem;
  if (problem) return toolWaits(problem, pluginFailed(app, project) ? TYPE_AGAIN : '');
  // No tool picked yet: an agent would run with none of the tool's block rules.
  return waitsForTool(app, project) ? PICK_FIRST : null;
}

// What stands between a turn and its agent: your Stop, the tool (its problem, or no pick yet),
// your Trust.
// True when the agent may start now.
export async function agentMayStart(
  app: AppState,
  ref: ChatRef,
  text: string,
  opts: ReplyOptions,
): Promise<boolean> {
  if (stoppedNow(app, ref)) return false;
  // Just opened: wait for the tool's handshake, so "starting" never refuses a turn.
  await toolReady(app, ref.project);
  const stops = toolStops(app, ref.project);
  if (stops) {
    note(app, ref, 'error', stops);
    return false;
  }
  const trusted = await trustedNow(app, ref.project);
  if (stoppedNow(app, ref)) return false;
  if (trusted) return true;
  // The queue still moves on. This turn waits for your Trust.
  holdForTrust(app, ref, text, opts);
  note(app, ref, 'error', NOT_TRUSTED_TURN);
  await offerTrust(app, ref.project, true, ref);
  return false;
}
