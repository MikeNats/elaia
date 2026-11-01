import { cardKey, isOldButton, type LineAction, type ChatLine, type ChatRef } from '@/shared';
import { bringCardUp, cardDone } from './line';
import { approveEpic } from '../epics/approve';
import { cutTickets } from '../epics/plan';
import { cancelTicket, closeTicket, merge, push } from '../tickets/buttons';
import { startTicket } from '../tickets/start';
import type { AppState } from '../../store/types';

// A button Elaia can press for you. Not: links (VS Code opens those), reply cards (your message
// itself answers them), and old buttons that do nothing now.
export function pressable(action: LineAction): boolean {
  if (isOldButton(action)) return false;
  return !['open', 'open-app', 'open-file', 'reply'].includes(action.kind);
}

// Presses a card's button, as the panel does: the card closes, then the button does its work.
export async function press(app: AppState, ref: ChatRef, card: ChatLine, a: LineAction) {
  cardDone(app, ref, cardKey(card));
  const p = ref.project;
  const at = a.thread ? { ...ref, thread: a.thread } : ref;
  const ticket = { project: p, thread: a.value };
  switch (a.kind) {
    case 'approve-epic':
    case 'approve-tickets': {
      const [slug = '', plan = ''] = a.value.split(':');
      return approveEpic(app, p, slug, a.kind === 'approve-epic' ? 'epic' : 'ticket', plan);
    }
    case 'cut-epic':
      return cutTickets(app, p, a.value);
    case 'push':
      return push(app, ticket);
    case 'merge':
      return merge(app, ticket);
    case 'close':
      return closeTicket(app, ticket);
    case 'cancel':
      return cancelTicket(app, ticket);
    case 'start':
      return startTicket(app, p, a.value, at, true);
  }
}

// What you do to a card: press its button, close it, or bring it under the newest answer.
// `press` is for presses from outside the panel (the end-to-end run).
export const cardActions = (app: AppState) => ({
  cardDone: (ref: ChatRef, card: string) => cardDone(app, ref, card),
  bringCardUp: (ref: ChatRef) => bringCardUp(app, ref),
  press: (ref: ChatRef, card: ChatLine, action: LineAction) => press(app, ref, card, action),
  cutTickets: (project: string, slug: string) => cutTickets(app, project, slug),
});
