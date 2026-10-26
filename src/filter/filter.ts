import type { AgentEvent } from '@/agents';
import type { ThreadEntry } from '@/shared';
import { approvalFor } from './approval';
import { splitChoices } from './choices';

const YES_NO = /\(\s*y\s*\/\s*n\s*\)/i;
// How a yes/no question starts. An open one ("Which table?") is answered by typing instead.
const YES_NO_START =
  /^(do|does|did|is|are|was|were|shall|should|can|could|will|would|may|have|has|ok|okay|ready|sound|sounds|look|looks|good|fine|agree|want)\b/i;

// The message ends by asking yes or no. Without buttons it is no card, and the chat looks done.
function endsYesNo(text: string): boolean {
  const last = (text.trimEnd().split('\n').at(-1) ?? '').replace(/\*\*/g, '').trim();
  return last.endsWith('?') && YES_NO_START.test(last);
}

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
  if (endsYesNo(text)) {
    const actions = [
      { kind: 'reply' as const, label: 'Yes', value: 'yes' },
      { kind: 'reply' as const, label: 'No', value: 'no' },
    ];
    return { ...base, kind: 'question', actions };
  }
  return { ...base, kind: text.trim().endsWith('?') ? 'question' : 'agent' };
}
