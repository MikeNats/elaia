import type { ChatRef } from '@/shared';
import { ticketOf } from '../chats/reply/whichAgent';
import { cardsInLine } from '../cards/line';
import type { AppState } from '../../store/types';

// Told to a ticket chat each turn: where its ticket is now, and what my screen shows for it.
// The agent cannot see the cards; without this it answers from its old memory.
export function liveTicket(app: AppState, ref: ChatRef): string {
  const ticket = ticketOf(app, ref);
  if (!ticket) return 'Elaia: this ticket is not in the open list right now.';
  const card = cardsInLine(app, ref)[0];
  const said = card?.text.split('\n')[0];
  const buttons = (card?.actions ?? []).map((a) => `[${a.label}]`).join(' ');
  return [
    `Elaia, live: this ticket is now "${ticket.stage}" — ${ticket.summary}.`,
    ...(ticket.waitsForYou ? [`It waits for me: ${ticket.waitsForYou}`] : []),
    card
      ? `My chat shows a card: "${said}" with the buttons ${buttons}.`
      : 'My chat shows no card.',
  ].join('\n');
}
