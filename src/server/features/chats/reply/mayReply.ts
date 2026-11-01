import type { ChatRef } from '@/shared';
import { note, workflowOf } from '../addLines';
import { stoppedNow } from '../stop';
import { toolReady } from '../../setup/projectTool';
import type { AppState } from '../../../store/types';

// Without its tool a project has no tickets, so no chat of it starts an agent.
function toolWaits(problem: string): string {
  const said = problem.trim();
  const end = /[.!?]$/.test(said) ? '' : '.';
  return `${said}${end} No chat in this project starts an agent until the tool works.`;
}

// True when the agent may start now: no Stop, and no tool that cannot work. No tool at all stops
// nothing: the chat still helps with the code.
export async function agentMayStart(app: AppState, ref: ChatRef): Promise<boolean> {
  if (stoppedNow(app, ref)) return false;
  // Just opened: wait for the tool's handshake, so "starting" never refuses a turn.
  await toolReady(app, ref.project);
  const { problem } = workflowOf(app, ref.project);
  if (problem) {
    note(app, ref, 'error', toolWaits(problem));
    return false;
  }
  return !stoppedNow(app, ref);
}
