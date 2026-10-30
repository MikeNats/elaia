import { isEnded, type EntryAction, type ThreadEntry, type Ticket } from '@/shared';
import type { Notebook } from '@/store';
import { BUILD_AGAIN } from './building';
import { askName, buildAgainName } from './cardNames';
import { keepCard } from './keepCard';
import { answeredSince, prLink } from './notebook';
import { planCard, type Plan } from './planCard';

// The one card a ticket's chat shows. The same `name` is the same card, even when its words
// change (the tool's question, say): it is not made again.
export interface Card {
  name: string;
  // Who says it: Elaia's chat side (plan, Build again) or the tool's side, as before.
  source: ThreadEntry['source'];
  text: string;
  actions: EntryAction[];
  // A VS Code notification too. A stop never rings (his rule, 2026-10-26).
  rings: boolean;
}

const toolCard = (name: string, text: string, actions: EntryAction[]): Card => ({
  name,
  source: 'tool',
  text,
  actions,
  rings: true,
});
const closeButton = (id: string): EntryAction => ({
  kind: 'close',
  label: 'Close ticket',
  value: id,
});

const PR_OPEN = 'Pushed, and the pull request is open. Merge it on GitHub, then close the ticket.';
const PUSHED = 'Pushed. Next: merge it into the base branch, then close the ticket.';

// The tool stopped and asks you something: its question, with its own answers as buttons.
function askCard(t: Ticket, ask: NonNullable<Ticket['asks']>): Card {
  const actions = ask.choices.map((c): EntryAction => ({
    kind: 'tool-answer',
    label: c.label,
    value: `${ask.id}:${c.id}`,
    thread: t.id,
  }));
  return toolCard(askName(ask.id), ask.text, actions);
}

// The acceptance checks are how you test it yourself, in the order the tool wrote them.
function howToTest(t: Ticket): string[] {
  if (t.criteria.length === 0) return ['No checks were written for this ticket.'];
  return ['How to test it by hand:', ...t.criteria.map((c, i) => `${i + 1}. ${c.text}`)];
}

// The steps QA did not check, by their number in the list above: you test those yourself.
function notChecked(t: Ticket): string[] {
  const steps = (t.qa.unchecked ?? []).flatMap((id) => {
    const at = t.criteria.findIndex((c) => c.id === id);
    return at < 0 ? [] : [String(at + 1)];
  });
  if (steps.length === 0) return [];
  return steps.length === 1
    ? ['', `QA did not check step ${steps[0]}. Test it yourself.`]
    : ['', `QA did not check steps ${steps.join(', ')}. Test them yourself.`];
}

// Ready: where to try it, how to test it by hand, then the PR.
function doneCard(t: Ticket): Card {
  const notes = t.qa.notes?.length ?? 0;
  const text = [
    '**Ready for you to test**',
    '',
    t.appUrl ? `Try it: ${t.appUrl}` : 'Start the app to try it.',
    '',
    ...howToTest(t),
    ...notChecked(t),
    ...(notes > 0 ? ['', `QA notes: ${notes} — see the right panel`] : []),
  ].join('\n');
  const open: EntryAction[] = t.appUrl
    ? [{ kind: 'open-app', label: 'Open the app', value: t.appUrl }]
    : [];
  return toolCard('done', text, [...open, { kind: 'push', label: 'Create the PR', value: t.id }]);
}

// Started, not ready, nothing running: Build again, with the tool's reason. A new reason
// is a new card.
function buildAgainCard(t: Ticket): Card {
  const text = [
    `**Not ready yet: ${t.title ?? t.id}**`,
    '',
    ...(t.waitsForYou ? [`Why it stopped: ${t.waitsForYou}`, ''] : []),
    'Build again? The coder goes on from where it stopped, then the review and the test run.',
  ].join('\n');
  const actions: EntryAction[] = [{ kind: 'start', label: 'Build again', value: t.id }];
  return { name: buildAgainName(t.waitsForYou), source: 'chat', text, actions, rings: false };
}

// What the ticket's chat shows now, from its notebook alone. Null: no card fits.
export function cardFor(book: Notebook, plan: Plan | null): Card | null {
  const t = book.ticket;
  if (isEnded(t) || t.working) return null;
  // Your Close waits for your Keep or Drop on each rule the tool learned: that card first.
  const keep = keepCard(book);
  if (keep) return keep;
  if (t.asks && !answeredSince(book)) return askCard(t, t.asks);
  // You answered it, and the tool said nothing new since: it is not asked again. Build again
  // goes on from there, so you are never left with no button.
  if (t.asks) return t.started && BUILD_AGAIN.has(book.stage) ? buildAgainCard(t) : null;
  // A ticket with a pull request never offers Create the PR, even if the tool forgot the link.
  if (prLink(book) !== null && (book.stage === 'ready' || book.stage === 'pushed'))
    return toolCard('pr-open', PR_OPEN, [closeButton(t.id)]);
  if (book.stage === 'pushed')
    return toolCard('pushed', PUSHED, [
      { kind: 'merge', label: 'Merge it', value: t.id },
      closeButton(t.id),
    ]);
  if (book.stage === 'ready') return doneCard(t);
  if (t.started && BUILD_AGAIN.has(book.stage)) return buildAgainCard(t);
  if (!t.started && t.specPath && plan) return planCard(t, plan);
  return null;
}
