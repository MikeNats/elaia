import type { ThreadRef } from '@/shared';
import { ticketOf } from './agent';
import type { AppState } from './types';

// Told to a ticket chat each turn: where its ticket is now, and what my screen shows for it.
// The agent cannot see the bar; without this it answers from its old memory.
export function liveTicket(app: AppState, ref: ThreadRef): string {
  const ticket = ticketOf(app, ref);
  if (!ticket) return 'Elaia: this ticket is not in the open list right now.';
  const next = app.projects.get(ref.project)?.next[ref.thread];
  const buttons = (next?.actions ?? []).map((a) => `[${a.label}]`).join(' ');
  return [
    `Elaia, live: this ticket is now "${ticket.stage}" — ${ticket.summary}.`,
    ...(ticket.waitsForYou ? [`It waits for me: ${ticket.waitsForYou}`] : []),
    `My screen shows under the chat: "${next?.text ?? 'nothing'}"${buttons ? ` with the buttons ${buttons}` : ', with no button'}.`,
  ].join('\n');
}
