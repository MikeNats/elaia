import { contextPrompt, type AgentChoice } from '@/server/services/agents/run';
import type { ChatRef } from '@/shared';
import { ticketOf } from './whichAgent';
import { latestHandoff, sinceClear } from '../handover/note';
import type { AppState } from '../../../store/types';

const TAIL = 20;

// A resumed session already knows the thread. A new one (new folder, or no sessions) gets it handed over.
export function promptFor(
  app: AppState,
  ref: ChatRef,
  folder: string,
  agent: AgentChoice,
  text: string,
): string {
  const { tail: shown, clearedAt } = sinceClear(app, ref, TAIL);
  // The thread up to this message: not the message itself (it is sent below), and not the ones
  // sent after it, which wait their turn.
  const yours = shown.findLastIndex((e) => e.kind === 'you' && e.text === text);
  const tail = yours >= 0 ? shown.slice(0, yours) : shown;
  const resumed = agent.kind === 'claude' && app.deps.store.sessions.get(ref, folder) !== null;
  const ticket = ticketOf(app, ref);
  // A ticket chat always gets its ticket, even before any line shows in it.
  if (resumed || (agent.kind === 'claude' && tail.length === 0 && !ticket)) return text;
  return contextPrompt({
    ticketId: ticket?.id ?? null,
    title: ticket?.title ?? null,
    specPath: ticket?.specPath ?? null,
    planPath: ticket?.planPath ?? null,
    folder,
    thread: ref.thread,
    handoff: latestHandoff(ref, clearedAt),
    tail,
    text,
  });
}

// What the agent gets, and the agent itself. A skill command (`/push 12`, say) works only
// as the first word of the prompt, so a fresh agent gets the thread in its system prompt instead.
export function promptAndAgent(
  app: AppState,
  ref: ChatRef,
  folder: string,
  agent: AgentChoice,
  text: string,
): { prompt: string; agent: AgentChoice } {
  if (agent.kind !== 'claude' || !text.startsWith('/'))
    return { prompt: promptFor(app, ref, folder, agent, text), agent };
  const context = promptFor(app, ref, folder, agent, '');
  if (!context) return { prompt: text, agent };
  const extraSystemPrompt = [agent.extraSystemPrompt, context].filter(Boolean).join('\n\n');
  return { prompt: text, agent: { ...agent, extraSystemPrompt } };
}
