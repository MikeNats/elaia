import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatButtons, ProjectState, LineAction } from '@/shared';
import { RightColumn } from '@/client/features/rightColumn/RightColumn';
import { makeTicket } from '../../../support/ticket';

afterEach(cleanup);

const ticket = makeTicket({
  id: 't1',
  worktree: '/wt/t1',
  prUrl: 'https://github.com/o/r/pull/7',
  step: 'build',
  criteria: [{ id: 'AC-1', text: 'export works' }],
  qa: { state: 'passed', results: [{ id: 'AC-1', result: 'pass', evidence: 'ok' }] },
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
    <RightColumn
      project={project}
      ticket={ticket}
      threadRef={{ project: project.path, thread }}
      post={vi.fn()}
    />,
  );
}

const titles = () =>
  [...document.querySelectorAll('.facts h2, .facts h3')].map((h) => h.textContent);
const foldButton = (name: string) => screen.getByRole('button', { name: new RegExp(name) });

describe('the right panel', () => {
  it('goes Steps, then Tokens', () => {
    facts();
    expect(titles()).toEqual(['Steps', '▸ Tokens']);
  });

  it('Tokens starts folded', () => {
    facts();
    expect(screen.queryByText('2.5M')).toBeNull();
    expect(foldButton('Tokens').getAttribute('aria-expanded')).toBe('false');
  });

  it('a click on a title opens or folds its section', () => {
    facts();
    fireEvent.click(foldButton('Tokens'));
    expect(screen.getByText('2.5M')).toBeTruthy();
    expect(foldButton('Tokens').textContent).toContain('▾');
  });

  it('keeps your choice in the same chat, and goes back to the defaults in another chat', () => {
    const { rerender } = facts();
    fireEvent.click(foldButton('Tokens'));
    const again = (thread: string) => (
      <RightColumn
        project={project}
        ticket={ticket}
        threadRef={{ project: project.path, thread }}
        post={vi.fn()}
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
  });

  it('has no Pull request section', () => {
    facts();
    expect(screen.queryByText('Pull request')).toBeNull();
    expect(screen.queryByText('Not opened yet.')).toBeNull();
  });

  it('Open diff and Open worktree sit in the links row under the buttons, only with a worktree', () => {
    const post = vi.fn();
    const show = (worktree: string | null) => (
      <RightColumn
        project={project}
        ticket={{ ...ticket, worktree }}
        threadRef={{ project: project.path, thread: 't1' }}
        post={post}
      />
    );
    const { rerender } = render(show('/wt/t1'));
    const links = document.querySelector('.now-top .now-links') as HTMLElement;
    fireEvent.click(within(links).getByRole('button', { name: 'Open diff' }));
    fireEvent.click(within(links).getByRole('button', { name: 'Open worktree' }));
    expect(post.mock.calls).toEqual([
      [{ type: 'open-diff', project: project.path, ticket: 't1' }],
      [{ type: 'open-folder', project: project.path, ticket: 't1' }],
    ]);
    rerender(show(null));
    expect(screen.queryByRole('button', { name: 'Open diff' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open worktree' })).toBeNull();
  });

  it('a project chat shows only its folded Tokens, with no count of open tickets', () => {
    render(
      <RightColumn
        project={project}
        ticket={null}
        threadRef={{ project: project.path, thread: 'project' }}
        post={vi.fn()}
      />,
    );
    expect(titles()).toEqual(['▸ Tokens']);
    expect(screen.queryByText('Open tickets')).toBeNull();
  });
});

describe('the top of the right column: what you can do now', () => {
  const ref = { project: project.path, thread: 't1' };
  const shown = (over: Partial<ChatButtons>): ChatButtons => ({
    says: [],
    buttons: [],
    links: [],
    ...over,
  });
  const top = (buttons: ChatButtons | undefined, t = ticket, post = vi.fn()) => {
    render(
      <RightColumn project={project} ticket={t} threadRef={ref} post={post} buttons={buttons} />,
    );
    return post;
  };

  it('comes right after the steps, with its plain lines, buttons and links, and no fold', () => {
    top(
      shown({
        says: ['Plan ready: add csv export', 'Goal: csv export', '2 tasks'],
        buttons: [{ kind: 'start', label: 'Build', value: 't1' }],
        links: [{ kind: 'open-file', label: 'Open the plan', value: 'docs/plan.md' }],
      }),
    );
    const first = document.querySelector('.now-top') as HTMLElement;
    expect(first.previousElementSibling?.querySelector('.steps')).not.toBeNull();
    expect(within(first).getByText('Goal: csv export')).toBeTruthy();
    expect(within(first).getByRole('button', { name: 'Build' })).toBeTruthy();
    expect(within(first).getByRole('button', { name: 'Open the plan' })).toBeTruthy();
    expect(first.querySelector('.fold-title')).toBeNull();
  });

  it.each<[LineAction, object]>([
    [
      { kind: 'start', label: 'Build', value: 't1' },
      { type: 'start-ticket', project: project.path, ticket: 't1' },
    ],
    [
      { kind: 'push', label: 'Create the PR', value: 't1' },
      { type: 'push', project: project.path, ticket: 't1' },
    ],
    [
      { kind: 'close', label: 'Close ticket', value: 't1' },
      { type: 'close-ticket', project: project.path, ticket: 't1' },
    ],
    [
      { kind: 'cancel', label: 'Cancel ticket', value: 't1' },
      { type: 'cancel-ticket', project: project.path, ticket: 't1' },
    ],
    [
      { kind: 'cut-epic', label: 'Cut the tickets', value: 'polish' },
      { type: 'cut-epic', project: project.path, slug: 'polish' },
    ],
    [
      { kind: 'approve-epic', label: 'Approve whole epic', value: 'polish:h1' },
      { type: 'approve-epic', project: project.path, epic: 'polish', approval: 'epic', plan: 'h1' },
    ],
    [
      { kind: 'approve-tickets', label: 'Approve tickets', value: 'polish:h1' },
      {
        type: 'approve-epic',
        project: project.path,
        epic: 'polish',
        approval: 'ticket',
        plan: 'h1',
      },
    ],
  ])('$label posts its plain message, and nothing else', (button, message) => {
    const post = top(shown({ buttons: [button] }));
    fireEvent.click(screen.getByRole('button', { name: button.label }));
    expect(post.mock.calls).toEqual([[message]]);
  });

  it('links open what they name', () => {
    const post = top(
      shown({
        links: [
          { kind: 'open-app', label: 'Open the app', value: 'http://localhost:4170' },
          { kind: 'open-file', label: 'Open the plan', value: 'docs/plan.md' },
          { kind: 'draw-plan', label: 'Show the plan map', value: 't1' },
        ],
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open the app' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open the plan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show the plan map' }));
    expect(post.mock.calls).toEqual([
      [{ type: 'open-app', url: 'http://localhost:4170' }],
      [{ type: 'open-file', project: project.path, path: 'docs/plan.md' }],
      [{ type: 'draw-plan', project: project.path, ticket: 't1' }],
    ]);
  });

  it('an epic chat, with no ticket, shows its buttons too', () => {
    render(
      <RightColumn
        project={project}
        ticket={null}
        threadRef={{ project: project.path, thread: 'epic-polish' }}
        post={vi.fn()}
        buttons={shown({ buttons: [{ kind: 'cut-epic', label: 'Cut the tickets', value: 'p' }] })}
      />,
    );
    expect(screen.getByRole('button', { name: 'Cut the tickets' })).toBeTruthy();
  });

  it('nothing to do and no worktree: no section', () => {
    top(undefined, { ...ticket, worktree: null });
    expect(document.querySelector('.now-top')).toBeNull();
  });

  it('Open the app, Open diff and Open worktree share one row under the PR button', () => {
    top(
      shown({
        buttons: [{ kind: 'push', label: 'Create the PR', value: 't1' }],
        links: [{ kind: 'open-app', label: 'Open the app', value: 'http://localhost:4170' }],
      }),
    );
    const row = document.querySelector('.now-buttons + .now-links') as HTMLElement;
    expect([...row.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Open the app',
      'Open diff',
      'Open worktree',
    ]);
  });

  it('no buttons at all: the diff and worktree links still show', () => {
    top(undefined);
    const row = document.querySelector('.now-links') as HTMLElement;
    expect([...row.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Open diff',
      'Open worktree',
    ]);
  });

  it('a ready ticket shows its buttons, with no test list and no Ticket section', () => {
    const ready = { ...ticket, stage: 'ready' as const };
    top(shown({ buttons: [{ kind: 'push', label: 'Create the PR', value: 't1' }] }), ready);
    expect(screen.getByRole('button', { name: 'Create the PR' })).toBeTruthy();
    expect(screen.queryByText('export works')).toBeNull();
    expect(screen.queryByText(/How to test/)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Ticket' })).toBeNull();
    expect(screen.queryByText('Stage')).toBeNull();
  });
});
