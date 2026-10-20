import type { FinishedRun, ThreadEntry, ThreadRef } from '@/shared';
import { record } from './record';
import type { AppState } from './types';
import { noteRun } from './usage';

const REPORT_MAX = 6000;
const NAMES: Record<string, string> = { build: 'Coder', qa: 'QA', review: 'Review' };

// The run's own report is what you see; "QA finished." goes to the activity. A run with no
// report, or one that failed, shows its line so the chat is never silent.
function endEntries(run: FinishedRun, said: string | null, at: string): ThreadEntry[] {
  const ok = run.exitCode === 0;
  const name = NAMES[run.role] ?? run.role;
  const report = said?.trim().slice(0, REPORT_MAX) ?? '';
  const line: ThreadEntry = {
    at,
    kind: ok ? 'progress' : 'finding',
    text: ok ? `${name} finished.` : `${name} stopped with an error (exit ${run.exitCode ?? '?'}).`,
    shown: !ok || !report,
    source: 'tool',
  };
  if (!report) return [line];
  return [line, { at, kind: 'progress', text: report, shown: true, source: 'tool' }];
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
  ref: ThreadRef,
  runs: FinishedRun[],
  announce: boolean,
): string[] {
  const ended: string[] = [];
  for (const run of runs) {
    // A run deleted while we copy it (a ticket closing) is tried again on the next refresh.
    if (!orNull(() => app.deps.store.runs.copy(ref, run.key, run.log))) continue;
    // The first look at a ticket copies old runs quietly; they are history, not news.
    if (!announce) continue;
    ended.push(run.role);
    record(app, ref, endEntries(run, run.lastWords, app.deps.now()));
    orNull(() => noteRun(app, ref, run.log));
  }
  return ended;
}
