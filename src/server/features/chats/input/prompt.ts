import type { AgentChoice } from '@/server/services/agents/chatAgent';
import type { ChatLine, ChatRef } from '@/shared';
import { ticketOf, type Uses } from '@/server/store/inMemory';
import { HOOK_MAX, TAIL, fitHistory } from '@/server/features/chats/guardrails/input/historyCaps';
import { fencedHistory } from '@/server/features/chats/guardrails/input/historyFence';

// What a fresh agent may see: the last shown lines after your last Clear.
function sinceClear(app: Uses<'deps'>, ref: ChatRef): ChatLine[] {
  const all = app.deps.store.threads.read(ref);
  const cut = all.findLastIndex((e) => e.kind === 'cleared');
  return all
    .slice(cut + 1)
    .filter((e) => e.shown)
    .slice(-TAIL);
}

// A resumed session already knows the thread. A new one (new folder, or no sessions) gets it handed over.
// `max`: keep it that short, dropping the oldest messages first.
function promptFor(
  app: Uses<'deps' | 'projects'>,
  ref: ChatRef,
  folder: string,
  text: string,
  max = Infinity,
): string {
  const shown = sinceClear(app, ref);
  // The thread up to this message: not the message itself (it is sent below), and not the ones
  // sent after it, which wait their turn.
  const yours = shown.findLastIndex((e) => e.kind === 'you' && e.text === text);
  const tail = yours >= 0 ? shown.slice(0, yours) : shown;
  const resumed = app.deps.store.sessions.get(ref, folder) !== null;
  const ticket = ticketOf(app, ref);
  // A ticket chat always gets its ticket, even before any line shows in it.
  if (resumed || (tail.length === 0 && !ticket)) return text;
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
  return fitHistory(tail, (kept) => contextPrompt({ ...base, tail: kept }), max);
}

// What the agent gets, and the agent itself. A skill command (`/push 12`, say) works only
// as the first word of the prompt, so a fresh agent gets the thread with its live lines instead.
export function promptAndAgent(
  app: Uses<'deps' | 'projects'>,
  ref: ChatRef,
  folder: string,
  agent: AgentChoice,
  text: string,
): { prompt: string; agent: AgentChoice } {
  if (!text.startsWith('/')) return { prompt: promptFor(app, ref, folder, text), agent };
  const live = agent.liveText ?? '';
  const context = promptFor(app, ref, folder, '', HOOK_MAX - live.length);
  if (!context) return { prompt: text, agent };
  // Not the system prompt: that is rendered fresh each turn, so the thread would be gone next turn.
  // The live lines first, so a cut never takes them.
  const liveText = [live, context].filter(Boolean).join('\n\n');
  return { prompt: text, agent: { ...agent, liveText } };
}

// A new session knows nothing. This hands it the ticket and the recent thread, so it can carry on.
export function contextPrompt(opts: {
  ticketId: string | null;
  title: string | null;
  specPath: string | null;
  planPath: string | null;
  folder: string;
  // The chat's name, so the agent can read all of it with `elaia show`.
  thread?: string;
  tail: ChatLine[];
  text: string;
}): string {
  const about = opts.ticketId
    ? `You are continuing ticket ${opts.ticketId}${opts.title ? ` (${opts.title})` : ''}, working in ${opts.folder}.`
    : `You are helping with the project at ${opts.folder}.`;
  const lines = [
    about,
    opts.specPath ? `Spec: ${opts.specPath}` : null,
    opts.planPath ? `Plan: ${opts.planPath}` : null,
    opts.thread
      ? `The whole chat so far: \`elaia show thread:${opts.thread}\`. Past work: \`elaia recall <words>\`.`
      : null,
  ];
  lines.push(...fencedHistory(opts.tail));
  // Empty when the message goes on its own (a skill command must be the prompt's first word).
  if (opts.text) lines.push('', 'My new message:', opts.text);
  return lines.filter((l) => l !== null).join('\n');
}
