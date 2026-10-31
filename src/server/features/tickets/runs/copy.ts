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

// Copies every finished background run once, before the tool deletes it. A copy is also how a run's
// end is noticed: its exit-code file appeared. Returns the roles of the runs that ended since the last look.
export function copyRuns(
  app: AppState,
  ref: ChatRef,
  runs: FinishedRun[],
  announce: boolean,
  ticket?: Ticket,
): string[] {
  const ended: string[] = [];
  for (const run of runs) {
    // A run deleted while we copy it (a ticket closing) is tried again on the next refresh.
    if (!orNull(() => app.deps.store.runs.copy(ref, run.key, run.log))) continue;
    // The first look at a ticket copies old runs quietly; they are history, not news.
    if (!announce) continue;
    ended.push(run.role);
    addLines(app, ref, notTwice(app, ref, endEntries(run, ticket, app.deps.now())));
    orNull(() => noteRun(app, ref, run.log));
  }
  return ended;
}
