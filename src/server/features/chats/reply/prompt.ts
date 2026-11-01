import { contextPrompt, type AgentChoice } from '@/server/services/agents/run';
import type { ChatLine, ChatRef } from '@/shared';
import { ticketOf } from './whichAgent';
import type { AppState } from '../../../store/types';

const TAIL = 20;
// Claude reads a hook's text in full only up to 10,000 characters; past that, a 2,000 preview.
const HOOK_MAX = 9_000;
// One old message in a cut-down thread.
const ENTRY_MAX = 400;

// What a fresh agent may see: the last shown lines after your last Clear.
function sinceClear(app: AppState, ref: ChatRef): ChatLine[] {
  const all = app.deps.store.threads.read(ref);
  const cut = all.findLastIndex((e) => e.kind === 'cleared');
  return all
    .slice(cut + 1)
    .filter((e) => e.shown)
    .slice(-TAIL);
}

// A resumed session already knows the thread. A new one (new folder, or no sessions) gets it handed over.
// `max`: keep it that short, dropping the oldest messages first.
export function promptFor(
  app: AppState,
  ref: ChatRef,
  folder: string,
  agent: AgentChoice,
  text: string,
  max = Infinity,
): string {
  const shown = sinceClear(app, ref);
  // The thread up to this message: not the message itself (it is sent below), and not the ones
  // sent after it, which wait their turn.
  const yours = shown.findLastIndex((e) => e.kind === 'you' && e.text === text);
  const tail = yours >= 0 ? shown.slice(0, yours) : shown;
  const resumed = agent.kind === 'claude' && app.deps.store.sessions.get(ref, folder) !== null;
  const ticket = ticketOf(app, ref);
  // A ticket chat always gets its ticket, even before any line shows in it.
  if (resumed || (agent.kind === 'claude' && tail.length === 0 && !ticket)) return text;
  const base = {
    ticketId: ticket?.id ?? null,
    title: ticket?.title ?? null,
    specPath: ticket?.specPath ?? null,
    planPath: ticket?.planPath ?? null,
    folder,
    thread: ref.thread,
    text,
  };
  if (max === Infinity) return contextPrompt({ ...base, tail });
  const short = tail.map((e) => ({ ...e, text: e.text.slice(0, ENTRY_MAX) }));
  for (let keep = short.length; keep > 0; keep--) {
    const prompt = contextPrompt({ ...base, tail: short.slice(short.length - keep) });
    if (prompt.length <= max) return prompt;
  }
  return contextPrompt({ ...base, tail: [] }).slice(0, max);
}

// What the agent gets, and the agent itself. A skill command (`/push 12`, say) works only
// as the first word of the prompt, so a fresh agent gets the thread with its live lines instead.
export function promptAndAgent(
  app: AppState,
  ref: ChatRef,
  folder: string,
  agent: AgentChoice,
  text: string,
): { prompt: string; agent: AgentChoice } {
  if (agent.kind !== 'claude' || !text.startsWith('/'))
    return { prompt: promptFor(app, ref, folder, agent, text), agent };
  const live = agent.liveText ?? '';
  const context = promptFor(app, ref, folder, agent, '', HOOK_MAX - live.length);
  if (!context) return { prompt: text, agent };
  // Not the system prompt: that is rendered fresh each turn, so the thread would be gone next turn.
  // The live lines first, so a cut never takes them.
  const liveText = [live, context].filter(Boolean).join('\n\n');
  return { prompt: text, agent: { ...agent, liveText } };
}
