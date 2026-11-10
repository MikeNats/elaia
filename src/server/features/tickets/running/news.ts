import { type FinishedRun, type Ticket, type ChatRef, type ChatLine } from '@/shared';
import type { AppState, Uses } from '@/server/store/inMemory';
import { addLines } from '@/server/features/chats/output/chatLines';
import type { Notebook } from '@/server/store/saved/tickets';
import { noteRun } from '@/server/features/chats/output/usageBar';

// The chat gets one short line for a run that ended.
function endLine(run: FinishedRun, t: Ticket | undefined, at: string): ChatLine | null {
  const text = runLine(run, t);
  if (!text) return null;
  // A run the tool paused ended on purpose: no error.
  const ok = run.exitCode === 0 || t?.builder === 'paused';
  return { at, kind: ok ? 'progress' : 'finding', text, shown: true, source: 'tool' };
}

// The same line twice in a row (two reviewers, both clean) shows once.
function notTwice(app: Uses<'deps'>, ref: ChatRef, line: ChatLine): ChatLine {
  const last = app.deps.store.threads
    .read(ref)
    .filter((e) => e.shown)
    .at(-1);
  return last?.text === line.text ? { ...line, shown: false } : line;
}

// A read that may find the file gone: the tool may delete its runs at close.
function orNull<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

// Marks every finished background run once. A new mark is also how a run's end is noticed.
export function noteEndedRuns(
  app: AppState,
  ref: ChatRef,
  runs: FinishedRun[],
  announce: boolean,
  ticket?: Ticket,
): void {
  for (const run of runs) {
    if (!orNull(() => app.deps.store.runs.mark(ref, run.key))) continue;
    // The first look at a ticket marks old runs quietly; they are history, not news.
    if (!announce) continue;
    const line = endLine(run, ticket, app.deps.now());
    if (line) addLines(app, ref, [notTwice(app, ref, line)]);
    orNull(() => noteRun(app, ref, run.log));
  }
}

// Marks one change once, and says it unless it is old news. It keeps the time it happened.
export function noteMove(
  app: AppState,
  ref: ChatRef,
  move: Ticket['moves'][number],
  tell: boolean,
): void {
  if (!orNull(() => app.deps.store.runs.mark(ref, `move-${move.key}`))) return;
  if (!tell) return;
  const line = { at: move.at, kind: 'progress', text: move.text, shown: true, source: 'tool' };
  addLines(app, ref, [line as ChatLine]);
}

// Every change and every run's end, in the order they happened. Each is marked once, on disk, so
// a reload repeats nothing and loses nothing. Before a ticket's first look, its moves are old news.
export function tellNews(
  app: AppState,
  ref: ChatRef,
  ticket: Ticket,
  runs: FinishedRun[],
  announceRuns: boolean,
): void {
  const tellMoves = !orNull(() => app.deps.store.runs.mark(ref, 'moves-first-look'));
  const news = [
    ...ticket.moves.map((m) => ({ at: m.at, tell: () => noteMove(app, ref, m, tellMoves) })),
    ...runs.map((r) => ({
      at: r.endedAt ?? app.deps.now(),
      tell: () => noteEndedRuns(app, ref, [r], announceRuns, ticket),
    })),
  ];
  for (const one of news.sort((a, b) => a.at.localeCompare(b.at))) one.tell();
}

const NAMES: Record<string, string> = { build: 'Build', review: 'Review', qa: 'QA' };
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

// A run's name in plain words: Build, Review, QA, or the tool's own role.
export const runName = (role: string) => NAMES[role] ?? role;

function qaLine(t: Ticket): string {
  const all = t.qa.results.length;
  const passed = t.qa.results.filter((r) => r.result === 'pass').length;
  return all > 0 ? `QA done: ${passed} of ${all} checks pass.` : 'QA finished.';
}

// One short line for a run that ended, from the ticket's own data: no tool words in it. Null: none.
export function runLine(run: FinishedRun, t: Ticket | undefined): string | null {
  const name = runName(run.role);
  if (t?.builder === 'paused') return `${name} paused.`;
  if (run.exitCode !== 0) return `${name} stopped with an error (exit ${run.exitCode ?? '?'}).`;
  // One reviewer's end says nothing about the round: the result comes with the ticket's moves.
  if (run.role === 'review') return null;
  if (!t) return `${name} finished.`;
  if (run.role === 'build') {
    if (t.waitsForYou) return 'Build stopped: it needs you.';
    const checks =
      t.checks === 'passed' ? ', all checks pass' : t.checks === 'failed' ? ', checks failed' : '';
    return `Build done: ${count(t.commits.length, 'commit')}${checks}.`;
  }
  if (run.role === 'qa') return qaLine(t);
  return `${name} finished.`;
}

// A ready ticket is never silent: one VS Code notification, no chat line, no turn. Its notebook says
// the stage before, so no ring on a first look, or again until it leaves ready and comes back.
export function ringWhenReady(
  app: Uses<'deps'>,
  ref: ChatRef,
  before: Notebook | null,
  ticket: Ticket,
): void {
  if (!before || before.stage === 'ready' || ticket.stage !== 'ready') return;
  app.deps.notify(`${ticket.title ?? ticket.id}: ready for you to test.`, ref);
}
