import type { EntryAction, Ticket, ThreadEntry } from '@/shared';
import { markWhere } from './cards';
import type { AppState } from './types';

// A ticket's own cards (Ready to push, Pushed, Needs you) come from its tracker. When the ticket
// moved on another way (you typed `push`, say), one that no longer fits goes.

const STAGE_BUTTONS = new Set<EntryAction['kind']>(['push', 'merge', 'close', 'open-app']);

function fits(e: ThreadEntry, t: Ticket): boolean {
  if (e.kind === 'needs-you') return !t.asks && e.text === `Needs you: ${t.waitsForYou}`;
  const kinds = (e.actions ?? []).map((a) => a.kind);
  // The tool's question fits while the tool still asks it.
  if (kinds.includes('tool-answer')) return t.asks?.text === e.text;
  return kinds.includes('push') ? t.stage === 'ready' : t.stage === 'pushed';
}

const isTrackerButton = (a: EntryAction) => STAGE_BUTTONS.has(a.kind) || a.kind === 'tool-answer';

// Only the tracker's cards: kind needs-you, or only stage buttons or the tool's own answers.
const isTicketCard = (e: ThreadEntry) =>
  e.source === 'tool' &&
  (e.kind === 'needs-you' || (e.kind === 'approval' && (e.actions ?? []).every(isTrackerButton)));

export function dropOldTicketCards(app: AppState, project: string, tickets: Ticket[]): void {
  for (const t of tickets)
    markWhere(app, { project, thread: t.id }, (e) => isTicketCard(e) && !fits(e, t), true);
}
