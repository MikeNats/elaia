import { describe, expect, it } from 'vitest';
import { cardFor } from '@/server/features/cards/ticketCard';
import { onPress, onTool } from '@/server/features/tickets/notebook';
import type { Stage, Ticket } from '@/shared';
import type { Notebook } from '@/server/store/saved';
import { makeTicket } from '../../../../support/ticket';

const AT = '2026-10-29T10:00:00Z';
const T = makeTicket().id;
// What a started ticket with no commits and an idle coder has left.
const NOT_STARTED = 'The coder has not started yet. Next: it builds the plan.';
const PR = 'https://github.com/x/shop/pull/47';
// A notebook that saw these tickets, in order.
const seen = (...tickets: Ticket[]): Notebook =>
  tickets.reduce<Notebook | null>((b, t) => onTool(b, t, AT), null)!;
const PLAN = {
  file: 'docs/x/plan.md',
  at: 1_761_732_000_000,
  facts: ['- Goal: csv export', '- 1 task'],
};
const askOf = (text: string) => ({
  id: 'qa-again',
  text,
  choices: [{ id: 'again', label: 'Check it again' }],
});

describe('the one card a ticket chat shows, from its notebook', () => {
  it('ready with a PR open: Close ticket, never Create the PR (H1)', () => {
    const card = cardFor(seen(makeTicket({ stage: 'ready', prUrl: PR })), null);
    expect(card).toMatchObject({ name: 'pr-open', source: 'tool', rings: true });
    expect(card?.text).toBe(
      'Pushed, and the pull request is open. Merge it on GitHub, then close the ticket.',
    );
    expect(card?.actions).toEqual([{ kind: 'close', label: 'Close ticket', value: T }]);
  });

  it('a PR link the tool gave once still counts after it forgets it (H2)', () => {
    const book = seen(makeTicket({ stage: 'pushed', prUrl: PR }), makeTicket({ stage: 'ready' }));
    expect(cardFor(book, null)?.name).toBe('pr-open');
  });

  it('ready, no PR: the Done card, word for word (H17)', () => {
    const ready = makeTicket({
      stage: 'ready',
      qa: { state: 'passed', results: [], notes: ['A share over 100% may be a bug.'] },
      appUrl: 'http://localhost:4170',
      criteria: [
        { id: 'AC-1', text: 'Open Layers → type 603550 on Ukraine → it shows 603550 km²' },
        { id: 'AC-2', text: 'Type an area on a subcategory → the server says no' },
      ],
    });
    const card = cardFor(seen(ready), null);
    expect(card).toMatchObject({ name: 'done', source: 'tool', rings: true });
    expect(card?.text).toBe(
      [
        '**Ready for you to test**',
        '',
        'Try it: http://localhost:4170',
        '',
        'How to test it by hand:',
        '1. Open Layers → type 603550 on Ukraine → it shows 603550 km²',
        '2. Type an area on a subcategory → the server says no',
        '',
        'QA notes: 1 — see the right panel',
      ].join('\n'),
    );
    expect(card?.actions).toEqual([
      { kind: 'open-app', label: 'Open the app', value: 'http://localhost:4170' },
      { kind: 'push', label: 'Create the PR', value: T },
    ]);
  });

  it('pushed, no PR: Merge it, then Close ticket (H17)', () => {
    const card = cardFor(seen(makeTicket({ stage: 'pushed' })), null);
    expect(card).toMatchObject({ name: 'pushed', source: 'tool', rings: true });
    expect(card?.text).toBe('Pushed. Next: merge it into the base branch, then close the ticket.');
    expect(card?.actions?.map((a) => a.label)).toEqual(['Merge it', 'Close ticket']);
  });

  it("the tool's question: its own words and answers, named by its id (H3)", () => {
    const one = cardFor(
      seen(makeTicket({ stage: 'testing', asks: askOf('QA passed (1).') })),
      null,
    );
    const two = cardFor(
      seen(makeTicket({ stage: 'testing', asks: askOf('QA passed (2).') })),
      null,
    );
    expect(one).toMatchObject({ name: 'ask:qa-again', source: 'tool', text: 'QA passed (1).' });
    expect(two?.name).toBe(one?.name);
    expect(one?.actions).toEqual([
      { kind: 'tool-answer', label: 'Check it again', value: 'qa-again:again', thread: T },
    ]);
  });

  it('you answered the question and the tool said nothing new: not asked again, Continue instead (H5)', () => {
    const t = makeTicket({
      stage: 'testing',
      waitsForYou: 'max rounds',
      asks: askOf('QA passed.'),
    });
    const card = cardFor(onPress(seen(t), 'answer', AT), null);
    expect(card?.name).toBe(`build-again:${NOT_STARTED} · max rounds`);
    expect(card?.actions?.map((a) => a.label)).toEqual(['Continue']);
    // Not started, or not at a build stage: still no card.
    const fresh = seen(makeTicket({ started: false, asks: askOf('QA passed.') }));
    expect(cardFor(onPress(fresh, 'answer', AT), null)).toBeNull();
  });

  it('started, not ready, nothing running: Continue with the reason; a new reason is a new card (H16)', () => {
    const stopped = cardFor(
      seen(makeTicket({ stage: 'building', waitsForYou: 'checks failed' })),
      null,
    );
    expect(stopped).toMatchObject({
      name: `build-again:${NOT_STARTED} · checks failed`,
      source: 'chat',
      rings: false,
    });
    expect(stopped?.text).toBe(
      [
        '**Not ready yet: add csv export**',
        '',
        NOT_STARTED,
        '',
        'Why it stopped: checks failed',
      ].join('\n'),
    );
    expect(stopped?.actions).toEqual([{ kind: 'start', label: 'Continue', value: T }]);
    expect(cardFor(seen(makeTicket({ stage: 'reviewing' })), null)?.name).toBe(
      `build-again:${NOT_STARTED}`,
    );
  });

  it('not started, a written plan: the plan card, named by its time (H14)', () => {
    const card = cardFor(seen(makeTicket({ started: false })), PLAN);
    const written = new Date(PLAN.at).toTimeString().slice(0, 5);
    expect(card).toMatchObject({ name: `plan:${PLAN.at}`, source: 'chat', rings: false });
    expect(card?.text).toBe(
      [
        '**Plan ready: add csv export**',
        '',
        '- Goal: csv export',
        '- 1 task',
        `- Written ${written}`,
        '',
        'Build it? The coder builds the plan, then the review and the test run. This chat waits and tells you the result.',
      ].join('\n'),
    );
    expect(card?.actions?.map((a) => a.label)).toEqual(['Build', 'Change it', 'Open the plan']);
    expect(cardFor(seen(makeTicket({ started: false })), null)).toBeNull();
  });

  it.each<Stage>(['planned', 'building', 'checking', 'reviewing', 'testing'])(
    'started at %s, nothing running: Continue (H19)',
    (stage) => {
      const card = cardFor(seen(makeTicket({ stage })), null);
      expect(card?.name).toBe(`build-again:${NOT_STARTED}`);
      expect(card?.actions?.map((a) => a.label)).toEqual(['Continue']);
    },
  );

  it.each<Stage>(['new', 'planning'])('started at %s: no card (H19)', (stage) => {
    expect(cardFor(seen(makeTicket({ stage })), PLAN)).toBeNull();
  });

  it('the tool asks and says why it stopped: its question, not Continue', () => {
    const t = makeTicket({ stage: 'reviewing', waitsForYou: 'max rounds', asks: askOf('3 left.') });
    expect(cardFor(seen(t), null)?.name).toBe('ask:qa-again');
  });

  it('ready, you answered its question and the tool said nothing new: no card (H5, by design)', () => {
    const asking = seen(makeTicket({ stage: 'ready', asks: askOf('QA passed.') }));
    expect(cardFor(asking, null)?.name).toBe('ask:qa-again');
    expect(cardFor(onPress(asking, 'answer', AT), null)).toBeNull();
  });

  it('no card while the tool works, or once the ticket ended', () => {
    expect(cardFor(seen(makeTicket({ stage: 'building', working: true })), null)).toBeNull();
    expect(cardFor(seen(makeTicket({ stage: 'closed', prUrl: PR })), null)).toBeNull();
    expect(
      cardFor(seen(makeTicket({ stage: 'new', started: false, specPath: null })), PLAN),
    ).toBeNull();
  });
});

describe('the Done card: what QA did not check', () => {
  const criteria = [
    { id: 'AC-1', text: 'a' },
    { id: 'AC-2', text: 'b' },
    { id: 'AC-3', text: 'c' },
  ];
  const doneText = (unchecked?: string[]) =>
    cardFor(
      seen(
        makeTicket({
          stage: 'ready',
          criteria,
          qa: { state: 'passed', results: [], ...(unchecked ? { unchecked } : {}) },
        }),
      ),
      null,
    )?.text ?? '';

  it('names the one step to test yourself, by its number in the list', () => {
    expect(doneText(['AC-2'])).toContain(
      'How to test it by hand:\n1. a\n2. b\n3. c\n\nQA did not check step 2. Test it yourself.',
    );
  });

  it('names every step when no QA tester ran', () => {
    expect(doneText(['AC-1', 'AC-2', 'AC-3'])).toContain(
      'QA did not check steps 1, 2, 3. Test them yourself.',
    );
  });

  it('says nothing when QA checked all, or an older plugin sends no list', () => {
    expect(doneText([])).not.toContain('did not check');
    expect(doneText()).not.toContain('did not check');
  });
});
