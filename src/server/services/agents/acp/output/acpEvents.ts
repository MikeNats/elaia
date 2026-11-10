import type { SessionUpdate } from '@agentclientprotocol/sdk';
import type { AgentEvent } from '@/server/services/agents/chatAgent';

// ACP sends the agent's words in small pieces. They are joined into one chat line, and a tool
// step or the end of the turn lets the joined words out.
export function acpEvents() {
  let words = '';
  const flush = (): AgentEvent[] => {
    const text = words.trim();
    words = '';
    return text ? [{ kind: 'text', text }] : [];
  };
  const take = (update: SessionUpdate): AgentEvent[] => {
    switch (update.sessionUpdate) {
      case 'agent_message_chunk':
        if (update.content.type === 'text') words += update.content.text;
        return [];
      case 'tool_call':
        return [...flush(), { kind: 'tool', name: update.kind ?? 'tool', summary: update.title }];
      case 'tool_call_update':
        if (update.status !== 'failed') return [];
        return [...flush(), { kind: 'tool-result', isError: true, text: update.title ?? 'failed' }];
      default:
        // Thoughts, plans, mode and usage news: nothing for the chat.
        return [];
    }
  };
  return { take, flush };
}
