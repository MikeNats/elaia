import type { AgentEvent } from '@/server/services/agents';
import type { ChatLine } from '@/shared';

// The one rule for what you see: words for you are shown, the agent's tool work is hidden.
export function toLines(event: AgentEvent, at: string): ChatLine[] {
  const entry = (kind: ChatLine['kind'], text: string, shown = true): ChatLine => ({
    at,
    kind,
    text,
    shown,
    source: 'chat',
  });
  switch (event.kind) {
    case 'session':
    case 'init':
      return [];
    case 'text':
      return [textEntry(event.text, at)];
    case 'tool':
      return [entry('tool', `${event.name} — ${event.summary}`, false)];
    case 'tool-result':
      return [entry('tool-result', `${event.isError ? 'error: ' : ''}${event.text}`, false)];
    case 'done':
      return event.isError && event.error ? [entry('error', event.error)] : [];
    case 'agent-start':
    case 'agent-step':
    case 'agent-end':
    case 'limits':
    case 'tokens':
      return [];
    case 'compacted':
      return [
        entry(
          'progress',
          'The agent was full and squeezed its own memory. Some detail may be lost.',
        ),
      ];
  }
}

// The agent's words, as words: a question gets no buttons, you answer it by typing (his call,
// 2026-10-31: fewer buttons, less noise).
function textEntry(text: string, at: string): ChatLine {
  const base = { at, text, shown: true, source: 'chat' as const };
  return { ...base, kind: text.trim().endsWith('?') ? 'question' : 'agent' };
}
