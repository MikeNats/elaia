import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProjectState, ChatLine } from '@/shared';
import { TicketFacts } from '@/client/features/facts/TicketFacts';
import { makeTicket } from '../../../support/ticket';

afterEach(cleanup);

const status = (text: string): ChatLine => ({
  at: '2026-10-22T10:05:00Z',
  kind: 'progress',
  text,
  shown: false,
  source: 'tool',
});

const ticket = makeTicket({
  id: 't1',
  worktree: '/wt/t1',
  prUrl: 'https://github.com/o/r/pull/7',
  step: 'build',
  criteria: [{ id: 'AC-1', text: 'export works' }],
  qa: {
    state: 'passed',
    results: [{ id: 'AC-1', result: 'pass', evidence: 'ok' }],
    notes: ['check the logs'],
  },
});

const project: ProjectState = {
  path: '/repos/shop',
  name: 'shop',
  tickets: [ticket],
  tokens: [
    {
      ticket: 't1',
      runs: 1,
      durationMs: 1,
      tokensIn: 1200,
      tokensOut: 10,
      tokensCacheRead: 2_500_000,
    },
  ],
  chatTokens: {},
  epics: [],
  error: null,
  stages: [
    { id: 'plan', label: 'Plan' },
    { id: 'build', label: 'Build' },
  ],
};

function facts(thread = 't1') {
  return render(
    <TicketFacts
      project={project}
      ticket={ticket}
      threadRef={{ project: project.path, thread }}
      post={vi.fn()}
      entries={[status('Coder started')]}
    />,
  );
}

const titles = () =>
  [...document.querySelectorAll('.facts h2, .facts h3')].map((h) => h.textContent);
const foldButton = (name: string) => screen.getByRole('button', { name: new RegExp(name) });

describe('the right panel', () => {
  it('goes Ticket, Tokens, Steps, Activity, QA, QA notes, Pull request', () => {
    facts();
    expect(titles()).toEqual([
      'Ticket',
      '▸ Tokens',
      'Steps',
      '▸ Activity',
      '▾ QA 1/1 pass',
      'QA notes',
      'Pull request',
    ]);
  });

  it('Tokens and Activity start folded, QA starts open', () => {
    facts();
    expect(screen.queryByText('2.5M')).toBeNull();
    expect(screen.queryByText(/Coder started/)).toBeNull();
    expect(screen.getByText('AC-1', { exact: false })).toBeTruthy();
    expect(foldButton('Tokens').getAttribute('aria-expanded')).toBe('false');
    expect(foldButton('QA').getAttribute('aria-expanded')).toBe('true');
  });

  it('a click on a title opens or folds its section', () => {
    facts();
    fireEvent.click(foldButton('Tokens'));
    expect(screen.getByText('2.5M')).toBeTruthy();
    expect(foldButton('Tokens').textContent).toContain('▾');
    fireEvent.click(foldButton('Activity'));
    expect(screen.getByText(/Coder started/)).toBeTruthy();
    fireEvent.click(foldButton('QA'));
    expect(screen.queryByText('AC-1', { exact: false })).toBeNull();
    expect(foldButton('QA').textContent).toContain('▸');
  });

  it('keeps your choice in the same chat, and goes back to the defaults in another chat', () => {
    const { rerender } = facts();
    fireEvent.click(foldButton('Tokens'));
    const again = (thread: string) => (
      <TicketFacts
        project={project}
        ticket={ticket}
        threadRef={{ project: project.path, thread }}
        post={vi.fn()}
        entries={[]}
      />
    );
    rerender(again('t1'));
    expect(screen.getByText('2.5M')).toBeTruthy();
    rerender(again('t2'));
    expect(screen.queryByText('2.5M')).toBeNull();
    rerender(again('t1'));
    expect(screen.queryByText('2.5M')).toBeNull();
  });

  it('has no Permissions section', () => {
    facts();
    expect(screen.queryByText('Permissions')).toBeNull();
    expect(screen.getByText('#7 · o/r')).toBeTruthy();
  });

  it('the Ticket section ends with Open diff and Open worktree, only with a worktree', () => {
    const post = vi.fn();
    const show = (worktree: string | null) => (
      <TicketFacts
        project={project}
        ticket={{ ...ticket, worktree }}
        threadRef={{ project: project.path, thread: 't1' }}
        post={post}
      />
    );
    const { rerender } = render(show('/wt/t1'));
    const section = screen.getByRole('heading', { name: 'Ticket' }).closest('section')!;
    fireEvent.click(within(section).getByRole('button', { name: 'Open diff' }));
    fireEvent.click(within(section).getByRole('button', { name: 'Open worktree' }));
    expect(post.mock.calls).toEqual([
      [{ type: 'open-diff', project: project.path, ticket: 't1' }],
      [{ type: 'open-folder', project: project.path, ticket: 't1' }],
    ]);
    rerender(show(null));
    expect(screen.queryByRole('button', { name: 'Open diff' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open worktree' })).toBeNull();
  });

  it('a project chat shows the project and its folded Tokens', () => {
    render(
      <TicketFacts
        project={project}
        ticket={null}
        threadRef={{ project: project.path, thread: 'project' }}
        post={vi.fn()}
        entries={[]}
      />,
    );
    expect(titles()).toEqual(['Project', '▸ Tokens']);
  });
});

describe('the coder lines', () => {
  const working = makeTicket({ id: 't1', working: true, builder: 'running' });
  const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`);
  const show = (coderLines?: string[], t = working) =>
    render(
      <TicketFacts
        project={{ ...project, tickets: [t] }}
        ticket={t}
        threadRef={{ project: project.path, thread: t.id }}
        coderLines={coderLines}
        post={vi.fn()}
      />,
    );

  it('shows the newest five, newest first, with no fold to open', () => {
    show(lines(7));
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(rows.slice(0, 5)).toEqual(['line 7', 'line 6', 'line 5', 'line 4', 'line 3']);
    expect(screen.queryByText('line 2')).toBeNull();
  });

  it('Show more brings the older ones', () => {
    show(lines(7));
    fireEvent.click(screen.getByRole('button', { name: 'Show more (2)' }));
    expect(screen.getByText('line 1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Show more/ })).toBeNull();
  });

  it('says the coder works only while it does', () => {
    show(lines(1));
    expect(screen.getByText('Coder now')).toBeTruthy();
    cleanup();
    show(lines(1), makeTicket({ id: 't1', builder: 'done' }));
    expect(screen.getByText('Coder said')).toBeTruthy();
  });

  it('shows nothing with no lines', () => {
    show([]);
    expect(screen.queryByText('Coder now')).toBeNull();
  });
});
