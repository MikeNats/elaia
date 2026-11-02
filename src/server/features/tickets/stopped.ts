import { isEnded, type ChatLine, type Ticket } from '@/shared';
import type { Notebook } from '@/server/store/saved/tickets';
import { workflowOf } from '@/server/features/setup/projectTool';
import { running } from '@/server/features/chats/send';
import { chatReply } from '@/server/features/chats/chatTurn';
import { onTell, updateNotebook } from './notebook';
import type { AppState } from '@/server/store/inMemory';

const MINUTE_MS = 60_000;
const TRIES = 3;
const BETWEEN_TRIES_MS = 5 * MINUTE_MS;
// A blocking review or failed checks usually go back to the coder by themselves.
const MAY_GO_ON_MS = 2 * MINUTE_MS;
// Older than this is old news: nobody waits for it now.
const OLD_MS = 24 * 60 * MINUTE_MS;

// When this stop began: the first of the tool's newest looks that give this reason. Null when the
// very first look gave it: the ticket was stopped before Elaia knew it, so it is old news.
function stoppedAt(history: Notebook['history'], reason: string): string | null {
  const looks = history.flatMap((l) => (l.kind === 'tool' ? [l] : []));
  const before = looks.findLastIndex((l) => l.waits !== reason);
  return before < 0 ? null : (looks[before + 1]?.at ?? null);
}

const isChatWords = (e: ChatLine) =>
  e.shown && e.source === 'chat' && (e.kind === 'agent' || e.kind === 'question');

// The reason the chat must tell you now; null when there is nothing to tell. All from what is
// saved, so a reload loses nothing. The chat's own words after the tell are the proof it was told.
export function stopToTell(book: Notebook, lines: ChatLine[], now: string): string | null {
  const t = book.ticket;
  const reason = t.waitsForYou;
  if (!reason || t.working || t.builder === 'paused' || isEnded(t)) return null;
  const at = stoppedAt(book.history, reason);
  if (!at) return null;
  const nowMs = Date.parse(now);
  const age = nowMs - Date.parse(at);
  const mayGoOn = t.review.state === 'blocking' || t.checks === 'failed';
  if (age > OLD_MS || (mayGoOn && age < MAY_GO_ON_MS)) return null;
  const since = lines.filter((e) => e.at >= at);
  // You wrote after the stop, and the chat answered: your message carried the reason to it.
  const you = since.findIndex((e) => e.kind === 'you');
  if (you >= 0 && since.slice(you).some(isChatWords)) return null;
  const tries = book.history.filter((l) => l.kind === 'tell' && l.at >= at);
  const last = tries.at(-1);
  if (!last) return reason;
  if (since.some((e) => e.at >= last.at && isChatWords(e))) return null;
  const tooSoon = nowMs - Date.parse(last.at) < BETWEEN_TRIES_MS;
  return tries.length >= TRIES || tooSoon ? null : reason;
}

const stopPrompt = (tool: string, reason: string) =>
  [
    `${tool} stopped this ticket and waits for me. Its reason: "${reason}".`,
    'Find out why: read the ticket state and the failure output. Change nothing.',
    'Then tell me in short plain words: what happened (one line), the next step, and who does it.',
  ].join('\n');

// A ticket that stopped for you, and you were not told yet: its chat wakes up and says why. A chat
// busy now is left alone: the next refresh looks again.
export function tellStops(app: AppState, project: string, tickets: Ticket[]): void {
  for (const t of tickets) {
    if (!t.waitsForYou) continue;
    const ref = { project, thread: t.id };
    const book = app.deps.store.notebooks.read(ref);
    if (!book || running(app, ref)) continue;
    const reason = stopToTell(book, app.deps.store.threads.read(ref), app.deps.now());
    if (!reason) continue;
    updateNotebook(app, ref, (b) => b && onTell(b, reason, app.deps.now()));
    void chatReply(app, ref, '', stopPrompt(workflowOf(app, project).name, reason));
  }
}
