import type { AgentEvent } from '@/server/services/agents/chatAgent';
import type { ChatLine, ChatRef } from '@/shared';
import type { Store } from '@/server/store/saved';

// Turns agent events into thread entries, and keeps the session and token books.
export function eventHandler(opts: {
  store: Store;
  ref: ChatRef;
  folder: string;
  resumed: boolean;
  now(): string;
  record(entries: ChatLine[]): void;
  agents(event: AgentEvent): void;
}) {
  const { store, ref, folder } = opts;
  let sawSession = false;
  // This turn's mark on each of its lines.
  const turn = opts.now();
  let resumeFailed = false;
  return {
    resumeFailed: () => resumeFailed,
    handle(events: AgentEvent[]): void {
      for (const event of events) {
        if (event.kind === 'session') {
          sawSession = true;
          store.sessions.set(ref, folder, event.sessionId);
        }
        // A resume that never started a session: the saved one is gone. Stay quiet; the caller retries.
        if (event.kind === 'done' && event.isError && opts.resumed && !sawSession) {
          resumeFailed = true;
          store.sessions.forget(ref, folder);
          continue;
        }
        if (event.kind === 'done' && event.tokens) {
          const t = store.sessionTotals.newPart(event.sessionId, event.tokens);
          store.tokens.add(ref, t);
          const tokens = t.in + t.out + t.cacheRead + t.cacheWrite;
          store.usage.add({ at: opts.now(), ...ref, cost: t.costUsd, tokens, source: 'chat' });
        }
        if (event.kind === 'limits')
          store.limits.set({ provider: event.provider, at: opts.now(), windows: event.windows });
        // Live news for the right panel and the chat bar: running agents, tokens so far, the
        // model and the commands.
        if (event.kind.startsWith('agent-') || event.kind === 'tokens' || event.kind === 'init')
          opts.agents(event);
        // Words being typed show live; the whole text line ends them.
        if (event.kind === 'words') opts.agents({ ...event, turn });
        if (event.kind === 'text') opts.agents(event);
        opts.record(toLines(event, opts.now()).map((line) => ({ ...line, turn })));
      }
    },
  };
}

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
    case 'words':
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
