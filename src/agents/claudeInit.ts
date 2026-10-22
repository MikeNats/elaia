import type { AgentEvent } from './types';
import type { Line } from './claudeShape';

// The init line: the session, then the real model and the slash commands (strings only).
export function initOf(line: Line): AgentEvent[] {
  const session = line.session_id ? [{ kind: 'session' as const, sessionId: line.session_id }] : [];
  const model = typeof line.model === 'string' ? line.model : null;
  const all: unknown[] = Array.isArray(line.slash_commands) ? line.slash_commands : [];
  const slashCommands = all.filter((c): c is string => typeof c === 'string');
  return [...session, { kind: 'init', model, slashCommands }];
}
