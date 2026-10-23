import type { AgentEvent } from '@/agents';
import type { ThreadEntry } from '@/shared';
import { approvalFor } from './approval';
import { splitChoices } from './choices';

const YES_NO = /\(\s*y\s*\/\s*n\s*\)/i;

// The one rule for what you see: words for you are shown, the agent's tool work is hidden.
export function toEntries(event: AgentEvent, at: string): ThreadEntry[] {
  const entry = (kind: ThreadEntry['kind'], text: string, shown = true): ThreadEntry => ({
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
    case 'done': {
      const failed = event.isError && event.error ? [entry('error', event.error)] : [];
      const around = (event.workedAround ?? []).map((d) =>
        entry('tool', `Refused, then found another way — ${d.tool}: ${d.summary}`, false),
      );
      return [...around, ...approvalFor(event.denied, at), ...failed];
    }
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

function textEntry(raw: string, at: string): ThreadEntry {
  const { body: text, choices } = splitChoices(raw);
  const base = { at, text, shown: true, source: 'chat' as const };
  if (choices.length > 0) {
    const actions = choices.map((c) => ({ kind: 'reply' as const, label: c, value: c }));
    return { ...base, kind: 'question', actions };
  }
  if (YES_NO.test(text)) {
    return {
      ...base,
      kind: 'approval',
      actions: [
        { kind: 'reply', label: 'Yes', value: 'yes' },
        { kind: 'reply', label: 'No', value: 'no' },
      ],
    };
  }
  return { ...base, kind: text.trim().endsWith('?') ? 'question' : 'agent' };
}
