import type { AgentRunner, AgentEvent } from '@/server/services/agents';
import type { ChatLine } from '@/shared';
import type { AgentChoice } from './choice';
import type { Ended } from './process';

// A line the chat itself says (a note, an error), shown in the thread.
export const chatLine = (now: () => string, kind: ChatLine['kind'], text: string) => ({
  at: now(),
  kind,
  text,
  shown: true,
  source: 'chat' as const,
});

const missingCommand = (command: string, agent: AgentChoice) =>
  `The agent command "${command}" was not found. Install it, or set ` +
  `${agent.kind === 'claude' ? 'elaia.claudePath' : 'elaia.agentCommand'}.`;

// How a turn's process ended: stopped, its command not found, or the agent's own end (a crash
// with no result line becomes an error). Lines go to `record`, the agent's events to `handle`.
export function replyEnded(
  ended: Ended,
  adapter: AgentRunner,
  agent: AgentChoice,
  to: { now(): string; record(entries: ChatLine[]): void; handle(events: AgentEvent[]): void },
): void {
  const say = (kind: ChatLine['kind'], text: string) => chatLine(to.now, kind, text);
  if (ended.stopped) to.record([say('progress', 'Stopped.')]);
  else if (ended.missing) to.record([say('error', missingCommand(adapter.command, agent))]);
  else to.handle(adapter.finish(ended.code, ended.stderr));
}
