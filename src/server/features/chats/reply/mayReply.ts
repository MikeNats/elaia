import type { ChatRef } from '@/shared';
import { note, workflowOf } from '../addLines';
import { stoppedNow } from '../stop';
import { pluginFailed, toolReady, waitsForTool } from '../../setup/projectTool';
import type { AppState } from '../../../store/types';

const PICK_FIRST = "Pick this project's workflow tool in the main chat first.";
const TYPE_AGAIN = 'Type its plugin command again in the main chat, or pick another tool.';

// Without its tool a project has no tickets, so no chat of it starts an agent.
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
  // No tool picked yet: no agent runs.
  return waitsForTool(app, project) ? PICK_FIRST : null;
}

// What stands between a turn and its agent: your Stop, the tool (its problem, or no pick yet).
// True when the agent may start now.
export async function agentMayStart(app: AppState, ref: ChatRef): Promise<boolean> {
  if (stoppedNow(app, ref)) return false;
  // Just opened: wait for the tool's handshake, so "starting" never refuses a turn.
  await toolReady(app, ref.project);
  const stops = toolStops(app, ref.project);
  if (stops) {
    note(app, ref, 'error', stops);
    return false;
  }
  return !stoppedNow(app, ref);
}
