import type { EntryAction, Ticket, ThreadEntry } from '@/shared';
import { markWhere } from './cards';
import type { AppState } from './types';

// A ticket's own cards (Ready to push, Pushed, Needs you) come from its tracker. When the ticket
// moved on another way (you typed `push`, say), one that no longer fits goes.

const STAGE_BUTTONS = new Set<EntryAction['kind']>(['push', 'merge', 'close', 'open-app']);

function fits(e: ThreadEntry, t: Ticket): boolean {
  if (e.kind === 'needs-you') return e.text === `Needs you: ${t.waitsForYou}`;
  const kinds = (e.actions ?? []).map((a) => a.kind);
  return kinds.includes('push') ? t.stage === 'ready' : t.stage === 'pushed';
}

// Only the tracker's cards: kind needs-you, or only stage buttons (not the worktree card).
const isTicketCard = (e: ThreadEntry) =>
  e.source === 'tool' &&
  (e.kind === 'needs-you' ||
    (e.kind === 'approval' && (e.actions ?? []).every((a) => STAGE_BUTTONS.has(a.kind))));

export function dropOldTicketCards(app: AppState, project: string, tickets: Ticket[]): void {
  for (const t of tickets)
    markWhere(app, { project, thread: t.id }, (e) => isTicketCard(e) && !fits(e, t), true);
}
