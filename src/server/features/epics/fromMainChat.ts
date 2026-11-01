import type { AgentChoice } from '@/server/services/agents/run';
import { MAIN_CHAT, type ChatRef } from '@/shared';

const EPIC = /\bepics?\b/i;

// You asked the main chat for an epic: that turn gets only the tools to write it.
export const asksForEpic = (ref: ChatRef, typed: string) =>
  ref.thread === MAIN_CHAT && EPIC.test(typed);

// You asked the main chat for an epic. Its whole job is to write the epic file; the epic's own
// chat does the research. Words alone did not stop it exploring first, so the turn gets no
// tools to explore with: only Write, and Bash within your allow rules (plus mv for the inbox).
export function forEpicHandOff(ref: ChatRef, typed: string, agent: AgentChoice): AgentChoice {
  if (!asksForEpic(ref, typed) || agent.kind !== 'claude') return agent;
  return {
    ...agent,
    tools: ['Write', 'Bash'],
    allowedTools: [...agent.allowedTools, 'Bash(mv:*)'],
  };
}
