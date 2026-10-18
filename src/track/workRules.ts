import type { ThreadEntry, Ticket } from '@/shared';

// One rule per thing a ticket can change. Each returns the entries for that change only.
export type Rule = (old: Ticket, now: Ticket, at: string) => ThreadEntry[];

export const ACTIVE_STATES = ['running', 'stalled'] as const;
const isActive = (state: string) => (ACTIVE_STATES as readonly string[]).includes(state);

export function glafkaEntry(
  at: string,
  kind: ThreadEntry['kind'],
  text: string,
  actions?: ThreadEntry['actions'],
): ThreadEntry {
  return { at, kind, text, shown: true, source: 'glafka', ...(actions ? { actions } : {}) };
}

export const stageRule: Rule = (old, now, at) =>
  old.stage === now.stage
    ? []
    : [{ ...glafkaEntry(at, 'progress', `Stage: ${now.stage}`), shown: false }];

// Only the start. A run's end is read from its exit-code file, so a run that ends between
// two looks is never missed (see copyRuns in the app).
export const coderRule: Rule = (old, now, at) =>
  isActive(now.builder) && !isActive(old.builder)
    ? [glafkaEntry(at, 'progress', 'Coder started')]
    : [];

export const stepsRule: Rule = (old, now, at) =>
  now.commits
    .filter((step) => !old.commits.includes(step))
    .map((step) => glafkaEntry(at, 'progress', `Commit: ${step}`));

export const checksRule: Rule = (old, now, at) =>
  old.checks !== now.checks && now.checks === 'passed'
    ? [glafkaEntry(at, 'progress', 'Checks passed.')]
    : [];

export const qaRule: Rule = (old, now, at) => {
  const seen = new Set(old.qa.results.map((r) => `${r.id}:${r.result}:${r.evidence}`));
  return now.qa.results
    .filter((r) => !seen.has(`${r.id}:${r.result}:${r.evidence}`))
    .map((r) =>
      r.result === 'pass'
        ? glafkaEntry(at, 'progress', `QA ${r.id} passed`)
        : glafkaEntry(
            at,
            'finding',
            `QA ${r.id} ${r.result === 'fail' ? 'failed' : 'could not be checked'} — ${r.evidence}`,
          ),
    );
};
