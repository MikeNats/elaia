import type { ChatRef } from '@/shared';
import { ticketOf, type AppState } from '@/server/store/inMemory';
import { buttonsOf } from '@/server/features/projects/projectList';

// Told to a ticket chat each turn: where its ticket is now, and which buttons my screen shows for
// it. The agent cannot see them; without this it answers from its old memory.
export function liveTicket(app: AppState, ref: ChatRef): string {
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

// What the main chat is told each turn, so it knows which worktree is which ticket.
export function ticketList(app: AppState, project: string): string {
  const tickets = app.projects.get(project)?.tickets ?? [];
  if (tickets.length === 0) return 'Elaia: this repo has no open tickets right now.';
  return [
    'Elaia: the open tickets in this repo. You may read their worktrees but not edit them,',
    'because a coder may be working there. Ticket — title — stage — worktree:',
    ...tickets.map(
      (t) =>
        `- ${t.id} — ${t.title ?? 'untitled'} — ${t.stage} — ${t.worktree ?? 'no worktree yet'}`,
    ),
  ].join('\n');
}
