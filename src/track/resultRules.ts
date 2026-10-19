import { isEnded } from '@/shared';
import type { Rule } from './workRules';
import { toolEntry } from './workRules';

export const reviewRule: Rule = (old, now, at) => {
  const seen = new Set(old.review.findings);
  const blocking = now.review.findings
    .filter((f) => !seen.has(f))
    .map((f) => toolEntry(at, 'finding', `Review: ${f}`));
  const clean = now.review.state === 'clean' && old.review.state !== 'clean';
  return clean ? [...blocking, toolEntry(at, 'progress', 'Review clean')] : blocking;
};

// Ready means review clean and QA done, so this card never comes before QA. It says the work
// is done, lets you try the app, and creates the pull request.
export const readyRule: Rule = (old, now, at) => {
  if (now.stage !== 'ready' || old.stage === 'ready') return [];
  const all = now.qa.results.length;
  const passed = now.qa.results.filter((r) => r.result === 'pass').length;
  const qa = all > 0 ? `QA passed ${passed} of ${all} checks` : 'QA is done';
  const tryIt = now.appUrl ? 'Try it yourself, then create' : 'Create';
  const text = `**Done.** The review is clean and ${qa}. ${tryIt} the pull request.`;
  const open = now.appUrl
    ? [{ kind: 'open-app' as const, label: 'Open the app', value: now.appUrl }]
    : [];
  return [
    toolEntry(at, 'approval', text, [
      ...open,
      { kind: 'push', label: 'Create the PR', value: now.id },
    ]),
  ];
};

// The tool stopped and waits for you: say why, once per reason, with what you can do (a step
// only a person may do runs in a terminal), and Next step.
export const waitsRule: Rule = (old, now, at) => {
  if (!now.waitsForYou || now.waitsForYou === old.waitsForYou) return [];
  const steps = now.personSteps.map((s) => ({
    kind: 'terminal' as const,
    label: s.label,
    value: s.command,
    thread: now.id,
  }));
  const next = { kind: 'advance' as const, label: 'Next step', value: now.id };
  return [toolEntry(at, 'needs-you', `Needs you: ${now.waitsForYou}`, [...steps, next])];
};

export const prRule: Rule = (old, now, at) =>
  !old.prUrl && now.prUrl ? [toolEntry(at, 'progress', `PR opened: ${now.prUrl}`)] : [];

// Pushed: what is left is merging and closing. A push never merges, so the card offers it
// (no GitHub) or says where to merge (a pull request); Close ticket runs the tool's close.
export const pushedRule: Rule = (old, now, at) => {
  if (old.stage === 'pushed' || now.stage !== 'pushed') return [];
  const close = { kind: 'close' as const, label: 'Close ticket', value: now.id };
  if (now.prUrl)
    return [
      toolEntry(
        at,
        'approval',
        'Pushed, and the pull request is open. Merge it on GitHub, then close the ticket.',
        [close],
      ),
    ];
  const merge = { kind: 'merge' as const, label: 'Merge it', value: now.id };
  return [
    toolEntry(
      at,
      'approval',
      'Pushed. Next: merge it into the base branch, then close the ticket.',
      [merge, close],
    ),
  ];
};

export const closeRule: Rule = (old, now, at) =>
  !isEnded(old) && isEnded(now)
    ? [toolEntry(at, 'progress', now.stage === 'cancelled' ? 'Ticket cancelled' : 'Ticket closed')]
    : [];
