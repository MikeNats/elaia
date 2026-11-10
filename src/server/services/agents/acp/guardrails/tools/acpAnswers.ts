import type { RequestPermissionRequest, RequestPermissionResponse } from '@agentclientprotocol/sdk';
import type { AgentChoice } from '@/server/services/agents/chatAgent';
import { NO_COMMIT } from '@/server/services/agents/guardrails/tools/noCommitRules';

// Copilot's own edit steps are refused while a coder owns the files. Shell commands may run: its
// sandbox keeps the folder read-only (copilotHome.ts).
const CHANGES = new Set(['edit', 'delete', 'move']);

// Elaia's deny rules are written for Claude: `Bash(<pattern>)`, where `*` is anything and
// `x:*` means "starts with x". The same rules stop the same commands here.
function denied(command: string, denyRules: string[]): boolean {
  return denyRules.some((rule) => {
    const pattern = /^Bash\((.*)\)$/.exec(rule)?.[1]?.replace(/:\*$/, '*');
    if (!pattern) return false;
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(`^${escaped}$`, 's').test(command.trim());
  });
}

function commandOf(req: RequestPermissionRequest): string {
  const input = req.toolCall.rawInput as { command?: unknown } | null | undefined;
  return typeof input?.command === 'string' ? input.command : (req.toolCall.title ?? '');
}

// Elaia answers the agent's questions itself, as Claude runs with no questions: yes, unless a
// coder owns the files or a deny rule names the command.
export function answerFor(
  req: RequestPermissionRequest,
  agent: Pick<AgentChoice, 'readOnly' | 'denyRules' | 'noCommit'>,
): RequestPermissionResponse {
  const kind = req.toolCall.kind ?? 'other';
  const rules = [...(agent.denyRules ?? []), ...(agent.noCommit ? NO_COMMIT : [])];
  const refuse =
    (agent.readOnly && CHANGES.has(kind)) || (kind === 'execute' && denied(commandOf(req), rules));
  const option = req.options.find((o) => o.kind === (refuse ? 'reject_once' : 'allow_once'));
  if (!option) return { outcome: { outcome: 'cancelled' } };
  return { outcome: { outcome: 'selected', optionId: option.optionId } };
}
