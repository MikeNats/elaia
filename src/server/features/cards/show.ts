import { answeredMark, isEnded, chatKey, type ChatLine, type ChatRef, type Ticket } from '@/shared';
import { buildOn } from '../tickets/build';
import { cardFor, type Card } from './ticketCard';
import { isBuildCard, isPlanCard } from './names';
import { cardsInLine } from './line';
import { lastCard, onCard, toolLines, updateNotebook } from '../tickets/notebook';
import { planOf, plannerOf } from '../tickets/plan/card';
import { addLines } from '../chats/addLines';
import { startTicket } from '../tickets/start';
import type { Notebook } from '@/server/store/saved';
import type { AppState } from '../../store/types';

// Something runs for this chat now: a turn here or in another window, one waiting its turn, a
// Build, or a step you pressed. Its card waits for the end.
function running(app: AppState, ref: ChatRef): boolean {
  const key = chatKey(ref);
  return (
    app.turns.isBusy(ref) ||
    app.queued.has(key) ||
    app.pressing.has(key) ||
    buildOn(app, ref) ||
    app.deps.store.locks.running(key)
  );
}

// Cards made before notebooks, so older than its first line: the old tracker's, old plan and
// Build cards (never the worktree-gone card: it has Cancel). They go once.
const OLD_BUTTONS = new Set<string>(['push', 'merge', 'close', 'start', 'tool-answer']);
function oldTicketCard(e: ChatLine, book: Notebook): boolean {
  const kinds = (e.actions ?? []).map((a) => a.kind as string);
  const first = book.history[0]?.at;
  if (e.card !== undefined || kinds.includes('cancel') || !first || e.at >= first) return false;
  return e.kind === 'needs-you' || (e.kind === 'approval' && kinds.some((k) => OLD_BUTTONS.has(k)));
}

// A refused Build's Try again (an error line with this ticket's Build button). It stands for
// the plan or Continue card while one fits, so that card is not made on top of it.
const retryCard = (e: ChatLine, id: string) =>
  e.card === undefined &&
  e.kind === 'error' &&
  (e.actions ?? []).some((a) => a.kind === 'start' && a.value === id);

// An epic you approved as a whole: its written plan builds with no card, once per plan time.
function builtAlone(app: AppState, ref: ChatRef, card: Card): boolean {
  if (!isPlanCard(card.name) || !plannerOf(app, ref.project, ref.thread).auto) return false;
  const key = `${ref.project}::${ref.thread}::${card.name}`;
  if (!app.autoStarted.has(key)) {
    app.autoStarted.add(key);
    void startTicket(app, ref.project, ref.thread, ref);
  }
  return true;
}

// The card the ticket's notebook asks for, made once. A ticket card that no longer fits goes.
export function showCard(app: AppState, ref: ChatRef, firstLook = false): void {
  const key = chatKey(ref);
  // Its old cards go on the first call that gets past the wait below, not only this one.
  if (firstLook) app.oldCardsLeft.add(key);
  const book = app.deps.store.notebooks.read(ref);
  // An ended ticket's card goes at once, even while its Close still runs.
  if (!book || (!isEnded(book.ticket) && running(app, ref))) return;
  // A notebook that never showed a card also drops them: its first look may have waited, and
  // VS Code restarted since.
  const dropOld = app.oldCardsLeft.has(key) || lastCard(book) === null;
  app.oldCardsLeft.delete(key);
  const t = book.ticket;
  const want = cardFor(book, !t.started && t.specPath ? planOf(app, ref.project, t) : null);
  const line = cardsInLine(app, ref);
  const gone = line.filter(
    (e) =>
      (e.card !== undefined && e.card !== want?.name) ||
      (dropOld && oldTicketCard(e, book)) ||
      (retryCard(e, t.id) && !(want && isBuildCard(want.name))),
  );
  const now = app.deps.now();
  addLines(
    app,
    ref,
    gone.map((e) => answeredMark(now, e, true)),
  );
  if (!want || line.some((e) => e.card === want.name)) return;
  if (builtAlone(app, ref, want)) return;
  // Another card is open (the agent's question, a Try again): this one comes once that is answered.
  if (line.length > gone.length) return;
  const { text, source, actions, name } = want;
  addLines(app, ref, [
    { at: now, kind: 'approval', text, shown: true, source, actions, card: name },
  ]);
  const rings = want.rings && toolLines(book) > 1 && lastCard(book) !== name;
  updateNotebook(app, ref, (b) => b && onCard(b, name, now));
  if (rings) app.deps.notify(`${ref.thread}: ${text}`, ref);
}

// Every listed ticket's chat gets its card. `firstLook`: tickets that just got their notebook.
export function showCards(
  app: AppState,
  project: string,
  tickets: Ticket[],
  firstLook: Set<string>,
) {
  for (const t of tickets) showCard(app, { project, thread: t.id }, firstLook.has(t.id));
}
