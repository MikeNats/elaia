import type { Line } from './lineShape';
import type { AgentEvent } from '../types';

const num = (record: Record<string, unknown> | undefined, key: string) =>
  typeof record?.[key] === 'number' ? (record[key] as number) : 0;

// This turn's tokens so far: the main agent's calls, each counted once.
export function tokensSoFar(
  line: Line,
  calls: Map<string, Record<string, unknown>>,
): AgentEvent | null {
  const usage = line.message?.usage;
  const id = line.message?.id;
  if (line.type !== 'assistant' || line.parent_tool_use_id || !usage || !id) return null;
  calls.set(id, usage);
  const sum = (key: string) => [...calls.values()].reduce((n, u) => n + num(u, key), 0);
  return {
    kind: 'tokens',
    tokens: {
      in: sum('input_tokens'),
      out: sum('output_tokens'),
      cacheRead: sum('cache_read_input_tokens'),
      cacheWrite: sum('cache_creation_input_tokens'),
    },
  };
}
