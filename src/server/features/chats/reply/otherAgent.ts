import type { AgentChoice } from '@/server/services/agents/run';
import type { ChatRef } from '@/shared';
import { workflowOf } from '../addLines';
import type { AppState } from '../../../store/types';

// Any other agent CLI: your command, else the workflow tool's default agent.
export async function commandAgent(
  app: AppState,
  ref: ChatRef,
  readOnly: boolean,
): Promise<AgentChoice> {
  if (readOnly) {
    throw new Error(
      'A coder is working in this ticket. A `command` agent cannot be kept from editing files, ' +
        'so this chat waits until the coder finishes.',
    );
  }
  const yours = app.deps.settings().agentCommand.trim();
  const command = yours || (await workflowOf(app, ref.project).agentCommand(ref.project));
  if (!command) {
    throw new Error(
      "No agent command. Set elaia.agentCommand, or a default agent in the workflow tool's settings.",
    );
  }
  return { kind: 'command', command };
}
