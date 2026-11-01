import type { ChatRef } from '@/shared';
import { ticketOf } from '../chats/reply/whichAgent';
import { buttonsOf } from '../projects/buttons';
import type { AppState } from '../../store/types';

// Told to a ticket chat each turn: where its ticket is now, and which buttons my screen shows for
// it. The agent cannot see them; without this it answers from its old memory.
export function liveTicket(app: AppState, ref: ChatRef): string {
  const ticket = ticketOf(app, ref);
  if (!ticket) return 'Elaia: this ticket is not in the open list right now.';
  const buttons = buttonsOf(app, ref).buttons.map((a) => `[${a.label}]`);
  return [
    `Elaia, live: this ticket is now "${ticket.stage}" — ${ticket.summary}.`,
    ...(ticket.waitsForYou ? [`It waits for me: ${ticket.waitsForYou}`] : []),
    buttons.length > 0
      ? `My screen shows the buttons ${buttons.join(' ')} in its right column.`
      : 'My screen shows no buttons.',
  ].join('\n');
}
