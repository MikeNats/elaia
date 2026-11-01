import type { Epic } from '@/server/store/epics';
import { epicChat, MAIN_CHAT } from '@/shared';
import { trustedEpics } from './approved';
import { chatReply } from '../chats/reply/reply';
import { note, addLines } from '../chats/addLines';
import { chatBusy } from '../chats/send/queue';
import type { AppState } from '../../store/types';

// The epic chat's first job: work out the tickets. The main chat only wrote the goal and brief.
function planningPrompt(slug: string, epic: Epic): string {
  const sources =
    epic.sources.length > 0 ? `Sources: ${epic.sources.join(', ')}` : 'No source files.';
  return [
    `Work out the tickets for this epic, "${epic.title}".`,
    `Goal: ${epic.goal}`,
    `Brief: ${epic.brief || epic.goal}`,
    sources,
    '',
    'Do the research it needs first. For reviews, run several at once with subagents (one per area,',
    'for example security, performance, bugs, tests), read their findings, and keep only real ones.',
    `Then write the tickets into docs/elaia/epics/${slug}/epic.json, as "tickets": [{"key", "title",`,
    '"brief": what to build and how we know it works, "dependsOn": [other keys]}]. A key is short',
    'kebab-case, like "csv-export": letters, digits and "-" only. Each ticket must be',
    'buildable and reviewable on its own. Change only "tickets" (and "goal" if it was unclear).',
    'Never touch status, approval, ticketId or state. Then stop with a short summary of the cut:',
    'Elaia shows me the cut to approve.',
  ].join('\n');
}

// The epic chat's first turn: talk it through with you. No tickets until you say so.
function brainstormPrompt(epic: Epic): string {
  const sources =
    epic.sources.length > 0 ? `Sources: ${epic.sources.join(', ')}` : 'No source files.';
  return [
    `Brainstorm this epic with me, "${epic.title}", before any tickets.`,
    `Goal: ${epic.goal}`,
    `Brief: ${epic.brief || epic.goal}`,
    sources,
    '',
    'Read what you need in the code. Then answer the questions in the brief, and ask me yours,',
    'one at a time. Do not write tickets into epic.json, do not start helpers to review a cut,',
    'and change no code. I press Cut the tickets when I am ready; only then are tickets cut.',
  ].join('\n');
}

export const createdWords = (title: string) =>
  `Created the epic "${title}". Its own chat brainstorms it with you first.`;

// A new epic with no tickets: say so in the main chat, open the epic chat, and start it.
export function startPlanning(app: AppState, project: string, slug: string, epic: Epic): void {
  const key = `${project}::plan::${slug}`;
  if (app.starting.has(key)) return;
  app.starting.add(key);
  const ref = { project, thread: epicChat(slug) };
  const text = createdWords(epic.title);
  const open = { kind: 'open' as const, label: 'Open epic chat', value: ref.thread };
  addLines(app, { project, thread: MAIN_CHAT }, [
    { at: app.deps.now(), kind: 'progress', text, shown: true, source: 'chat', actions: [open] },
  ]);
  app.deps.post({ type: 'focus', ref });
  // Elaia's turn, not yours: no line in your name.
  void chatReply(app, ref, '', brainstormPrompt(epic)).finally(() => app.starting.delete(key));
}

// Cut the tickets, pressed: the brainstorm ends, and the chat cuts. Refused while the chat answers.
export async function cutTickets(app: AppState, project: string, slug: string): Promise<void> {
  const ref = { project, thread: epicChat(slug) };
  const epic = trustedEpics(app, project).find((e) => e.slug === slug)?.epic;
  if (!epic) return note(app, ref, 'error', `The epic file of "${slug}" cannot be read now.`);
  if (chatBusy(app, ref))
    return note(
      app,
      ref,
      'error',
      'The chat is still answering. Wait for it, then cut the tickets.',
    );
  await chatReply(app, ref, 'Cut the tickets', planningPrompt(slug, epic));
}
