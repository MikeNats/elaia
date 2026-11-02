import { describe, expect, it } from 'vitest';
import { onTool } from '@/server/features/tickets/notebook';
import { ticketButtons } from '@/server/features/tickets/ticketButtons';
import { NO_BUTTONS, type Stage, type Ticket } from '@/shared';
import type { Notebook } from '@/server/store/saved/tickets';
import { makeTicket } from '../../../../support/ticket';

const AT = '2026-10-29T10:00:00Z';
const T = makeTicket().id;
const PR = 'https://github.com/x/shop/pull/47';
// A notebook that saw these tickets, in order.
const seen = (...tickets: Ticket[]): Notebook =>
  tickets.reduce<Notebook | null>((b, t) => onTool(b, t, AT), null)!;
const PLAN = {
  file: 'docs/x/plan.md',
  at: 1_761_732_000_000,
  facts: ['Goal: csv export', '1 task'],
};
const labels = (book: Notebook, plan: typeof PLAN | null = null, gone = false) =>
  ticketButtons(book, plan, gone).buttons.map((b) => b.label);

describe('the buttons of a ticket chat, from its notebook', () => {
  it('not started, a written plan: Build, the plan as plain text, and a link to it', () => {
    const b = ticketButtons(seen(makeTicket({ started: false })), PLAN, false);
    expect(b.says).toEqual(['Plan ready: add csv export', 'Goal: csv export', '1 task']);
    expect(b.buttons).toEqual([{ kind: 'start', label: 'Build', value: T }]);
    expect(b.links).toEqual([{ kind: 'open-file', label: 'Open the plan', value: PLAN.file }]);
    expect(b.says.join(' ')).not.toContain('docs/');
  });

  it('no plan file, no spec, or a Build that started: no Build (it never starts twice)', () => {
    expect(ticketButtons(seen(makeTicket({ started: false })), null, false)).toEqual(NO_BUTTONS);
    const noSpec = seen(makeTicket({ stage: 'new', started: false, specPath: null }));
    expect(ticketButtons(noSpec, PLAN, false)).toEqual(NO_BUTTONS);
    // Its plan is still there: once started, only words go on from here.
    expect(ticketButtons(seen(makeTicket({ started: true })), PLAN, false)).toEqual(NO_BUTTONS);
  });

  it('a changed plan shows the new goal', () => {
    const book = seen(makeTicket({ started: false }));
    const changed = { ...PLAN, at: PLAN.at + 1, facts: ['Goal: csv and tsv', '2 tasks'] };
    expect(ticketButtons(book, changed, false).says).toEqual([
      'Plan ready: add csv export',
      'Goal: csv and tsv',
      '2 tasks',
    ]);
  });

  it('ready, no PR: Create the PR, with Open the app when there is an address', () => {
    const ready = makeTicket({
      stage: 'ready',
      appUrl: 'http://localhost:4170',
      criteria: [{ id: 'AC-1', text: 'a' }],
    });
    expect(ticketButtons(seen(ready), null, false)).toEqual({
      says: ['Ready for you to test.'],
      buttons: [{ kind: 'push', label: 'Create the PR', value: T }],
      links: [{ kind: 'open-app', label: 'Open the app', value: 'http://localhost:4170' }],
    });
    const noApp = ticketButtons(seen(makeTicket({ stage: 'ready' })), null, false);
    expect(noApp.links).toEqual([]);
    expect(noApp.says).toEqual([
      'Ready for you to test.',
      'Start the app to try it.',
      'No checks were written for this ticket.',
    ]);
  });

  it('ready with a PR open: Close ticket and the PR link, never Create the PR', () => {
    const b = ticketButtons(seen(makeTicket({ stage: 'ready', prUrl: PR })), null, false);
    expect(b.buttons).toEqual([{ kind: 'close', label: 'Close ticket', value: T }]);
    expect(b.links).toEqual([{ kind: 'open-app', label: 'Open the pull request', value: PR }]);
    expect(b.says).toEqual([
      'Pushed, and the pull request is open. Merge it on GitHub, then close the ticket.',
    ]);
  });

  it('a PR link the tool gave once still counts after it forgets it', () => {
    const book = seen(makeTicket({ stage: 'pushed', prUrl: PR }), makeTicket({ stage: 'ready' }));
    expect(book.ticket.prUrl).toBeNull();
    expect(labels(book)).toEqual(['Close ticket']);
    expect(ticketButtons(book, null, false).links[0]?.value).toBe(PR);
  });

  it('pushed, no PR: Close ticket only. Merge it is gone: you say it in words', () => {
    const b = ticketButtons(seen(makeTicket({ stage: 'pushed' })), null, false);
    expect(b.buttons.map((x) => x.label)).toEqual(['Close ticket']);
    expect(b.links).toEqual([]);
    expect(b.says[0]).toContain('say so in the chat');
  });

  it('worktree gone: one plain line, with Close ticket and Cancel ticket', () => {
    const b = ticketButtons(seen(makeTicket({ stage: 'building' })), null, true);
    expect(b.says).toHaveLength(1);
    expect(b.says[0]).toContain('The worktree folder is gone');
    expect(b.buttons).toEqual([
      { kind: 'close', label: 'Close ticket', value: T },
      { kind: 'cancel', label: 'Cancel ticket', value: T },
    ]);
  });

  it('a gone worktree never offers Create the PR, and keeps a PR link it knows', () => {
    expect(labels(seen(makeTicket({ stage: 'ready' })), null, true)).not.toContain('Create the PR');
    const pr = ticketButtons(seen(makeTicket({ stage: 'ready', prUrl: PR })), null, true);
    expect(pr.links.map((l) => l.value)).toEqual([PR]);
  });

  it('a coder works, or the ticket ended: nothing shows, whatever else fits', () => {
    const working = seen(makeTicket({ stage: 'ready', working: true }));
    expect(ticketButtons(working, null, true)).toEqual(NO_BUTTONS);
    const closed = seen(makeTicket({ stage: 'closed', prUrl: PR }));
    expect(ticketButtons(closed, null, false)).toEqual(NO_BUTTONS);
  });

  it.each<Stage>(['new', 'planning', 'planned', 'building', 'checking', 'reviewing', 'testing'])(
    'started at %s, nothing running: no button, whatever the reason',
    (stage) => {
      const stopped = seen(makeTicket({ stage, waitsForYou: 'checks failed' }));
      expect(ticketButtons(stopped, PLAN, false)).toEqual(NO_BUTTONS);
    },
  );
});

describe('ready: what QA did not check', () => {
  const criteria = [
    { id: 'AC-1', text: 'a' },
    { id: 'AC-2', text: 'b' },
    { id: 'AC-3', text: 'c' },
  ];
  const says = (unchecked?: string[]) =>
    ticketButtons(
      seen(
        makeTicket({
          stage: 'ready',
          criteria,
          qa: { state: 'passed', results: [], ...(unchecked ? { unchecked } : {}) },
        }),
      ),
      null,
      false,
    ).says;

  it('names the one step to test yourself, by its number in the list', () => {
    expect(says(['AC-2'])).toContain('QA did not check step 2. Test it yourself.');
  });

  it('names every step when no QA tester ran', () => {
    expect(says(['AC-1', 'AC-2', 'AC-3'])).toContain(
      'QA did not check steps 1, 2, 3. Test them yourself.',
    );
  });

  it('says nothing when QA checked all, or an older plugin sends no list', () => {
    expect(says([]).join(' ')).not.toContain('did not check');
    expect(says().join(' ')).not.toContain('did not check');
  });
});
