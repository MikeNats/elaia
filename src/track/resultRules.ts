import { isEnded } from '@/shared';
import type { Rule } from './workRules';
import { glafkaEntry } from './workRules';

export const reviewRule: Rule = (old, now, at) => {
  const seen = new Set(old.review.findings);
  const blocking = now.review.findings
    .filter((f) => !seen.has(f))
    .map((f) => glafkaEntry(at, 'finding', `Review: ${f}`));
  const clean = now.review.state === 'clean' && old.review.state !== 'clean';
  return clean ? [...blocking, glafkaEntry(at, 'progress', 'Review clean')] : blocking;
};

// Ready means review clean and QA done, so the Push button never comes before QA.
export const readyRule: Rule = (old, now, at) =>
  now.stage === 'ready' && old.stage !== 'ready'
    ? [
        glafkaEntry(at, 'approval', 'Ready to push', [
          { kind: 'push', label: 'Push it', value: now.id },
        ]),
      ]
    : [];

// The tool stopped and waits for you: say why, once per reason.
export const waitsRule: Rule = (old, now, at) =>
  now.waitsForYou && now.waitsForYou !== old.waitsForYou
    ? [glafkaEntry(at, 'needs-you', `Needs you: ${now.waitsForYou}`)]
    : [];

export const prRule: Rule = (old, now, at) =>
  !old.prUrl && now.prUrl ? [glafkaEntry(at, 'progress', `PR opened: ${now.prUrl}`)] : [];

// Pushed: what is left is merging and closing. glafka never merges, so the card offers it
// (no GitHub) or says where to merge (a pull request), and Close ticket runs glafka's close.
export const pushedRule: Rule = (old, now, at) => {
  if (old.stage === 'pushed' || now.stage !== 'pushed') return [];
  const close = { kind: 'close' as const, label: 'Close ticket', value: now.id };
  if (now.prUrl)
    return [
      glafkaEntry(
        at,
        'approval',
        'Pushed, and the pull request is open. Merge it on GitHub, then close the ticket.',
        [close],
      ),
    ];
  const merge = { kind: 'merge' as const, label: 'Merge it', value: now.id };
  return [
    glafkaEntry(
      at,
      'approval',
      'Pushed. Next: merge it into the base branch, then close the ticket.',
      [merge, close],
    ),
  ];
};

export const closeRule: Rule = (old, now, at) =>
  !isEnded(old) && isEnded(now)
    ? [
        glafkaEntry(
          at,
          'progress',
          now.stage === 'cancelled' ? 'Ticket cancelled' : 'Ticket closed',
        ),
      ]
    : [];
