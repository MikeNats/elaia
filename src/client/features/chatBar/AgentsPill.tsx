import type { LiveAgent } from '@/shared';

// ● N agents: the helper agents this chat runs now. The dot is lit while any run; hover for
// their names.
export function AgentsPill({ agents }: { agents: LiveAgent[] }) {
  const n = agents.length;
  return (
    <span
      className={`bar-agents${n > 0 ? ' lit' : ''}`}
      title={agents.map((a) => a.about).join('\n')}
    >
      <span className="dot">●</span> {n} {n === 1 ? 'agent' : 'agents'}
    </span>
  );
}
