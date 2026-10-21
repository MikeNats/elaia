import { isEnded, type ThreadEntry, type Ticket } from '@/shared';
import type { Rule } from './workRules';
import { hidden, toolEntry } from './workRules';

export const reviewRule: Rule = (old, now, at) => {
  const seen = new Set(old.review.findings);
  const blocking = now.review.findings
    .filter((f) => !seen.has(f))
    .map((f) => hidden(at, 'finding', `Review: ${f}`));
  const clean = now.review.state === 'clean' && old.review.state !== 'clean';
  return clean ? [...blocking, hidden(at, 'progress', 'Review clean')] : blocking;
};

// Ready means review clean and QA done, so this card never comes before QA. It says the work
// is done, lets you try the app, and creates the pull request.
export const readyRule: Rule = (old, now, at) =>
  now.stage === 'ready' && old.stage !== 'ready' ? [doneCard(now, at)] : [];

// The Done card for a ready ticket.
export function doneCard(now: Ticket, at: string): ThreadEntry {
  const all = now.qa.results.length;
  const passed = now.qa.results.filter((r) => r.result === 'pass').length;
  const qa = all > 0 ? `QA passed ${passed} of ${all} checks` : 'QA is done';
  const tryIt = now.appUrl ? 'Try it yourself, then create' : 'Create';
  const text = `**Done.** The review is clean and ${qa}. ${tryIt} the pull request.`;
  const open = now.appUrl
    ? [{ kind: 'open-app' as const, label: 'Open the app', value: now.appUrl }]
    : [];
  return toolEntry(at, 'approval', text, [
    ...open,
    { kind: 'push', label: 'Create the PR', value: now.id },
  ]);
}

// The tool stopped and asks you something: its question, with its own answers as buttons.
export const asksRule: Rule = (old, now, at) => {
  const ask = now.asks;
  if (!ask || (old.asks?.id === ask.id && old.asks.text === ask.text)) return [];
  const actions = ask.choices.map((c) => ({
    kind: 'tool-answer' as const,
    label: c.label,
    value: `${ask.id}:${c.id}`,
    thread: now.id,
  }));
  return [toolEntry(at, 'approval', ask.text, actions)];
};

// The tool stopped with no question: say why, once per reason, with what only a person may do
// (a step at a terminal). Its question, when it has one, says it instead.
export const waitsRule: Rule = (old, now, at) => {
  if (now.asks || !now.waitsForYou || now.waitsForYou === old.waitsForYou) return [];
  const steps = now.personSteps.map((s) => ({
    kind: 'terminal' as const,
    label: s.label,
    value: s.command,
    thread: now.id,
  }));
  return [toolEntry(at, 'needs-you', `Needs you: ${now.waitsForYou}`, steps)];
};

export const prRule: Rule = (old, now, at) =>
  !old.prUrl && now.prUrl ? [hidden(at, 'progress', `PR opened: ${now.prUrl}`)] : [];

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
