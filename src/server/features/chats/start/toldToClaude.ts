import type { ChatRef } from '@/shared';
import { ticketOf, type Uses } from '@/server/store/inMemory';
import { trustedEpic } from '@/server/store/guardrails/tools/trustedEpics';
import { buttonsOf } from '../output/buttons';

// Told to a ticket chat each turn: where its ticket is now, and which buttons my screen shows for
// it. The agent cannot see them; without this it answers from its old memory.
export function liveTicket(app: Uses<'buttons' | 'projects'>, ref: ChatRef): string {
  const ticket = ticketOf(app, ref);
  if (!ticket) return 'Elaia: this ticket is not in the open list right now.';
  const buttons = buttonsOf(app, ref).buttons.map((a) => `[${a.label}]`);
  return [
    `Elaia, live: this ticket "${ticket.title ?? ticket.id}" is now "${ticket.stage}" — ${ticket.summary}.`,
    ...(ticket.waitsForYou ? [`It waits for me: ${ticket.waitsForYou}`] : []),
    buttons.length > 0
      ? `My screen shows the buttons ${buttons.join(' ')} in its right column.`
      : 'My screen shows no buttons.',
  ].join('\n');
}

// What changes each turn in an epic's chat: its status and how far each ticket is.
export function epicLive(app: Uses<'deps' | 'projects'>, project: string, slug: string): string {
  const epic = trustedEpic(app, project, slug);
  if (!epic)
    return `Elaia: this chat belongs to the epic in docs/elaia/epics/${slug}/, which cannot be read right now.`;
  const open = app.projects.get(project)?.tickets ?? [];
  const lines = epic.tickets.map((t) => {
    const live = open.find((o) => o.id === t.ticketId);
    const where = live ? `${live.stage}, ${live.summary}` : t.state;
    return `- ${t.key} — ${t.title} — ${t.ticketId ?? 'not started'} — ${where}`;
  });
  return [
    `Elaia: you are the chat of the epic "${epic.title}" (docs/elaia/epics/${slug}/epic.json, status: ${epic.status}).`,
    `Goal: ${epic.goal}`,
    ...(lines.length > 0
      ? ['Its tickets — key — title — ticket id — where it is:', ...lines]
      : [
          `No tickets yet. Brainstorm the epic with me (brief: ${epic.brief || epic.goal}). Cut tickets`,
          'only after I press Cut the tickets.',
        ]),
  ].join('\n');
}
