import type { ThreadEntry, Ticket } from '@/shared';

// One rule per thing a ticket can change. Each returns the entries for that change only.
export type Rule = (old: Ticket, now: Ticket, at: string) => ThreadEntry[];

export const ACTIVE_STATES = ['running', 'stalled'] as const;
const isActive = (state: string) => (ACTIVE_STATES as readonly string[]).includes(state);

export function toolEntry(
  at: string,
  kind: ThreadEntry['kind'],
  text: string,
  actions?: ThreadEntry['actions'],
): ThreadEntry {
  return { at, kind, text, shown: true, source: 'tool', ...(actions ? { actions } : {}) };
}

// A status line: saved for the right panel's activity, not shown in the chat.
export const hidden = (at: string, kind: ThreadEntry['kind'], text: string): ThreadEntry => ({
  ...toolEntry(at, kind, text),
  shown: false,
});

export const stageRule: Rule = (old, now, at) =>
  old.stage === now.stage ? [] : [hidden(at, 'progress', `Stage: ${now.stage}`)];

// Only the start. A run's end is read from its exit-code file, so a run that ends between
// two looks is never missed (see copyRuns in the app).
export const coderRule: Rule = (old, now, at) =>
  isActive(now.builder) && !isActive(old.builder) ? [hidden(at, 'progress', 'Coder started')] : [];

export const stepsRule: Rule = (old, now, at) =>
  now.commits
    .filter((step) => !old.commits.includes(step))
    .map((step) => hidden(at, 'progress', `Commit: ${step}`));

export const checksRule: Rule = (old, now, at) =>
  old.checks !== now.checks && now.checks === 'passed'
    ? [hidden(at, 'progress', 'Checks passed.')]
    : [];

export const qaRule: Rule = (old, now, at) => {
  const seen = new Set(old.qa.results.map((r) => `${r.id}:${r.result}:${r.evidence}`));
  return now.qa.results
    .filter((r) => !seen.has(`${r.id}:${r.result}:${r.evidence}`))
    .map((r) =>
      r.result === 'pass'
        ? hidden(at, 'progress', `QA ${r.id} passed`)
        : hidden(
            at,
            'finding',
            `QA ${r.id} ${r.result === 'fail' ? 'failed' : 'could not be checked'} — ${r.evidence}`,
          ),
    );
};
