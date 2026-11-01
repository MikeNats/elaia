import type { ChatRef, Ticket } from '@/shared';
import type { Notebook } from '@/server/store/saved';
import type { AppState } from '../../store/types';

// A ready ticket is never silent: one VS Code notification, no chat line, no turn. Its notebook says
// the stage before, so no ring on a first look, or again until it leaves ready and comes back.
export function ringWhenReady(
  app: AppState,
  ref: ChatRef,
  before: Notebook | null,
  ticket: Ticket,
): void {
  if (!before || before.stage === 'ready' || ticket.stage !== 'ready') return;
  app.deps.notify(`${ticket.title ?? ticket.id}: ready for you to test.`, ref);
}
