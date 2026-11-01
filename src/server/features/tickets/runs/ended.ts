import type { FinishedRun, ChatLine, ChatRef, Ticket } from '@/shared';
import { addLines } from '../../chats/addLines';
import { runLine } from './name';
import type { AppState } from '../../../store/types';
import { noteRun } from './usage';

const REPORT_MAX = 6000;

// The chat gets one short line; the run's own report waits on the right, one click away.
function endEntries(run: FinishedRun, t: Ticket | undefined, at: string): ChatLine[] {
  // A run the tool paused ended on purpose: no error.
  const ok = run.exitCode === 0 || t?.builder === 'paused';
  const line: ChatLine = {
    at,
    kind: ok ? 'progress' : 'finding',
    text: runLine(run, t),
    shown: true,
    source: 'tool',
  };
  const report = run.lastWords?.trim().slice(0, REPORT_MAX) ?? '';
  if (!report) return [line];
  return [line, { at, kind: 'report', text: report, shown: false, source: 'tool' }];
}

// The same line twice in a row (two reviewers, both clean) shows once.
function notTwice(app: AppState, ref: ChatRef, entries: ChatLine[]): ChatLine[] {
  const last = app.deps.store.threads
    .read(ref)
    .filter((e) => e.shown)
    .at(-1);
  const [line, ...rest] = entries;
  if (!line || last?.text !== line.text) return entries;
  return [{ ...line, shown: false }, ...rest];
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
    addLines(app, ref, notTwice(app, ref, endEntries(run, ticket, app.deps.now())));
    orNull(() => noteRun(app, ref, run.log));
  }
}
