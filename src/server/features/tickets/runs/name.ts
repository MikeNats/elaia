import type { FinishedRun, Ticket } from '@/shared';

const NAMES: Record<string, string> = { build: 'Build', review: 'Review', qa: 'QA' };
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

// A run's name in plain words: Build, Review, QA, or the tool's own role.
export const runName = (role: string) => NAMES[role] ?? role;

function reviewLine(t: Ticket): string {
  if (t.review.state === 'clean') return 'Review done: clean.';
  if (t.review.state !== 'blocking') return 'Review finished.';
  return `Review done: ${count(t.review.findings.length, 'problem')} — the coder fixes them.`;
}

function qaLine(t: Ticket): string {
  const all = t.qa.results.length;
  const passed = t.qa.results.filter((r) => r.result === 'pass').length;
  return all > 0 ? `QA done: ${passed} of ${all} checks pass.` : 'QA finished.';
}

// One short line for a run that ended, from the ticket's own data: no tool words in it.
export function runLine(run: FinishedRun, t: Ticket | undefined): string {
  const name = runName(run.role);
  if (t?.builder === 'paused') return `${name} paused.`;
  if (run.exitCode !== 0)
    return `${name} stopped with an error (exit ${run.exitCode ?? '?'}). Details on the right.`;
  if (!t) return `${name} finished.`;
  if (run.role === 'build') {
    if (t.waitsForYou) return 'Build stopped: it needs you.';
    const checks =
      t.checks === 'passed' ? ', all checks pass' : t.checks === 'failed' ? ', checks failed' : '';
    return `Build done: ${count(t.commits.length, 'commit')}${checks}.`;
  }
  if (run.role === 'review') return reviewLine(t);
  if (run.role === 'qa') return qaLine(t);
  return `${name} finished.`;
}
