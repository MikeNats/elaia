import type { ClaudeLine } from '@/server/services/agents/claude/guardrails/output/claudeLineCheck';
import type { AgentEvent } from '@/server/services/agents/chatAgent';

const STARTS_AGENT = new Set(['Task', 'Agent']);

// The agents a chat started this turn, by tool-use id: true when one runs in the background.
export type Helpers = Map<string, boolean>;

// The agents a chat starts (Task / Agent tool) and what each one is doing right now.
// A background agent answers "launched" at once: only its task_notification line ends it.
export function agentsOf(line: ClaudeLine, running: Helpers): AgentEvent[] {
  if (line.type === 'system') return taskOf(line, running);
  if (line.parent_tool_use_id) return [];
  const content = Array.isArray(line.message?.content) ? line.message.content : [];
  const out: AgentEvent[] = [];
  for (const b of content) {
    if (
      line.type === 'assistant' &&
      b.type === 'tool_use' &&
      b.id &&
      STARTS_AGENT.has(b.name ?? '')
    ) {
      running.set(b.id, false);
      const input = (b.input ?? {}) as Record<string, unknown>;
      const about = typeof input.description === 'string' ? input.description : 'an agent';
      out.push({ kind: 'agent-start', id: b.id, about });
    }
    const id = b.tool_use_id;
    if (line.type === 'user' && b.type === 'tool_result' && id && running.get(id) === false) {
      running.delete(id);
      out.push({ kind: 'agent-end', id });
    }
  }
  return out;
}

// Claude's task lines: started (in the background or not), a step in plain words, finished.
// A background agent outlives its turn, so steps and ends are read with no memory of the start:
// only an agent's steps name its type, and an end of something unknown changes nothing.
function taskOf(line: ClaudeLine, running: Helpers): AgentEvent[] {
  const id = line.tool_use_id;
  if (!id) return [];
  if (line.subtype === 'task_started' && running.has(id) && line.is_backgrounded) {
    running.set(id, true);
    return [{ kind: 'agent-start', id, about: line.description ?? 'an agent', background: true }];
  }
  if (line.subtype === 'task_progress' && line.subagent_type && line.description)
    return [{ kind: 'agent-step', id, doing: line.description }];
  if (line.subtype === 'task_notification') {
    running.delete(id);
    return [{ kind: 'agent-end', id }];
  }
  return [];
}
