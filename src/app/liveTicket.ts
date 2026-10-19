import type { ThreadRef } from '@/shared';
import { ticketOf } from './agent';
import { cardsInLine } from './cards';
import type { AppState } from './types';

// Told to a ticket chat each turn: where its ticket is now, and what my screen shows for it.
// The agent cannot see the cards; without this it answers from its old memory.
export function liveTicket(app: AppState, ref: ThreadRef): string {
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
