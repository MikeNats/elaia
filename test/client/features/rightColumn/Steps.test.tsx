import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProjectState, Ticket } from '@/shared';
import { RightColumn } from '@/client/features/rightColumn/RightColumn';
import { makeTicket } from '../../../support/ticket';

afterEach(cleanup);

const STAGES: NonNullable<ProjectState['stages']> = [
  { id: 'plan', label: 'Plan' },
  { id: 'build', label: 'Build', shows: 'commits' },
  { id: 'checks', label: 'Checks', shows: 'checks' },
  { id: 'review', label: 'Review', shows: 'review' },
  { id: 'close', label: 'Close' },
];

// Each test its own chat: the page keeps what was opened per chat.
let chats = 0;

function show(over: Partial<Ticket>, coderNow?: string, stages = STAGES) {
  const ticket = makeTicket({ id: 't1', ...over });
  const project: ProjectState = {
    path: '/repos/shop',
    name: 'shop',
    tickets: [ticket],
    tokens: [],
    chatTokens: {},
    epics: [],
    error: null,
    stages,
  };
  render(
    <RightColumn
      project={project}
      ticket={ticket}
      threadRef={{ project: project.path, thread: `chat-${++chats}` }}
      coderNow={coderNow}
      post={vi.fn()}
    />,
  );
}

const row = (label: string) => screen.getByText(label).closest('li') as HTMLElement;
const lines = (label: string) =>
  [...row(label).querySelectorAll('.step-lines li')].map((li) => li.textContent);

describe("Steps: the tool's own steps", () => {
  it('marks the steps before as done, this one as now, the rest as to come', () => {
    show({ step: 'review' });
    expect(row('Plan').className).toContain('done');
    expect(row('Build').className).toContain('done');
    expect(row('Review').className).toContain('now');
    expect(row('Close').className).toContain('next');
  });

  it('marks the step now with a filled blue dot; done ✓, to come ○', () => {
    show({ step: 'review' });
    const mark = (label: string) => row(label).querySelector('.step-mark');
    expect(mark('Review')?.className).toContain('step-dot');
    expect(mark('Review')?.textContent).toBe('●');
    expect(mark('Plan')?.textContent).toBe('✓');
    expect(mark('Plan')?.className).not.toContain('step-dot');
    expect(mark('Close')?.textContent).toBe('○');
  });

  it('comes before everything else in the right column', () => {
    show({ step: 'build' });
    const first = document.querySelector('.facts')?.firstElementChild;
    expect(first?.querySelector('.steps')).not.toBeNull();
  });

  it('no steps from the tool: no section', () => {
    show({ step: null }, undefined, []);
    expect(document.querySelector('.steps')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Steps' })).toBeNull();
  });
});

describe('Steps: each one opens and folds', () => {
  const built = { commits: ['first', 'second'], checks: 'passed' as const };

  it('only the step now starts open', () => {
    show({ ...built, step: 'build', builder: 'running' });
    expect(lines('Build')).toEqual(['Working…', 'second', 'first']);
    show({ ...built, step: 'review', review: { state: 'running', findings: [] } });
    expect(screen.getAllByText('reviewing')).toHaveLength(1);
    expect(screen.queryAllByText('first')).toHaveLength(1);
  });

  it('a finished step opens with a click, and folds again', () => {
    show({ ...built, step: 'review' });
    expect(lines('Build')).toEqual([]);
    const open = () => screen.getByRole('button', { name: /Build/ });
    expect(open().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(open());
    expect(lines('Build')).toEqual(['second', 'first']);
    fireEvent.click(open());
    expect(lines('Build')).toEqual([]);
  });

  it('a step still to come is locked, even with something to say', () => {
    show({ commits: ['first'], checks: 'failed', step: 'plan' });
    expect(screen.queryByRole('button', { name: /Build/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Checks/ })).toBeNull();
    expect(lines('Build')).toEqual([]);
    expect(lines('Checks')).toEqual([]);
  });

  it('every row keeps the same place for its arrow, so all the steps line up', () => {
    show({ ...built, step: 'review', review: { state: 'running', findings: [] } });
    const arrows = [...document.querySelectorAll('.step')].map(
      (row) => row.querySelector('.fold-mark')?.textContent,
    );
    expect(arrows).toEqual(['', '▸', '▸', '▾', '']);
  });

  it('a step with nothing to say has no button', () => {
    show({ ...built, step: 'build' });
    expect(screen.queryByRole('button', { name: /Plan/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Close/ })).toBeNull();
  });
});

describe('Steps: every row shows', () => {
  const commits = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'];

  it('a long list shows in full, newest first', () => {
    show({ step: 'build', commits });
    expect(lines('Build')).toEqual(['c7', 'c6', 'c5', 'c4', 'c3', 'c2', 'c1']);
  });
});

describe('Steps: what each one says', () => {
  it('Build while the coder works: what it does now, then its commits, newest first', () => {
    show({ step: 'build', builder: 'running', commits: ['first', 'second'] }, '→ Commit Task 4');
    expect(lines('Build')).toEqual(['Working on: Commit Task 4', 'second', 'first']);
  });

  it('Build after the coder ended: its commits only', () => {
    show({ step: 'build', builder: 'done', commits: ['first'] }, 'old words');
    expect(lines('Build')).toEqual(['first']);
  });

  it('Checks: passed or failed', () => {
    show({ step: 'checks', checks: 'passed' });
    expect(lines('Checks')).toEqual(['all checks pass']);
    cleanup();
    show({ step: 'checks', checks: 'failed' });
    expect(lines('Checks')).toEqual(['checks failed']);
  });

  it('Review: running, clean, or each problem', () => {
    show({ step: 'review', review: { state: 'running', findings: [] } });
    expect(lines('Review')).toEqual(['reviewing']);
    cleanup();
    show({ step: 'review', review: { state: 'clean', findings: [] } });
    expect(lines('Review')).toEqual(['clean']);
    cleanup();
    show({ step: 'review', review: { state: 'blocking', findings: ['no test', 'a bug'] } });
    expect(lines('Review')).toEqual(['problem: no test', 'problem: a bug']);
  });

  it('a commit row has its own check mark; other lines do not', () => {
    show({ step: 'build', builder: 'running', commits: ['first'] }, 'words');
    expect(screen.getByText('first').className).toBe('step-commit');
    expect(screen.getByText('Working on: words').className).toBe('step-working');
  });

  it('Checks and Review lines have no check mark, because they can be bad news', () => {
    show({ step: 'review', review: { state: 'blocking', findings: ['no test'] } });
    expect(screen.getByText('problem: no test').className).not.toBe('step-commit');
  });
});

describe('The right column has less in it now', () => {
  it('no Activity and no coder section', () => {
    show({ step: 'build', builder: 'running', worktree: '/wt/t1' }, 'words');
    expect(screen.queryByRole('button', { name: /Activity/ })).toBeNull();
    expect(screen.queryByText('Coder now')).toBeNull();
  });
});

describe('Steps: an optional step', () => {
  const WITH_OPTIONAL: NonNullable<ProjectState['stages']> = [
    { id: 'plan', label: 'Plan' },
    { id: 'review', label: 'Review', shows: 'review' },
    { id: 'changes', label: 'Changes', optional: true },
    { id: 'pr', label: 'Pull request' },
  ];

  it('is hidden for a ticket that never used it', () => {
    show({ step: 'pr' }, undefined, WITH_OPTIONAL);
    expect(screen.queryByText('Changes')).toBeNull();
    expect(row('Review').className).toContain('done');
    expect(row('Pull request').className).toContain('now');
  });

  it('is the step now while the ticket is at it', () => {
    show({ step: 'changes', usedSteps: ['changes'] }, undefined, WITH_OPTIONAL);
    expect(row('Review').className).toContain('done');
    expect(row('Changes').className).toContain('now');
    expect(row('Pull request').className).toContain('next');
  });

  it('shows as done once the ticket used it and moved on', () => {
    show({ step: 'pr', usedSteps: ['changes'] }, undefined, WITH_OPTIONAL);
    expect(row('Changes').className).toContain('done');
    expect(row('Pull request').className).toContain('now');
  });

  it('a ticket at it is enough, even with no used steps listed', () => {
    show({ step: 'changes' }, undefined, WITH_OPTIONAL);
    expect(row('Changes').className).toContain('now');
  });

  it('while its coder works: what it does now, like Build', () => {
    show({ step: 'changes', builder: 'running' }, '→ Fix the review notes', WITH_OPTIONAL);
    expect(lines('Changes')).toEqual(['Working on: Fix the review notes']);
  });

  it('after its coder ended: nothing to open', () => {
    show({ step: 'changes', builder: 'done' }, 'old words', WITH_OPTIONAL);
    expect(screen.queryByRole('button', { name: /Changes/ })).toBeNull();
  });
});

describe('Steps: the live line goes under the step now only', () => {
  const WITH_CHANGES: NonNullable<ProjectState['stages']> = [
    ...STAGES.slice(0, 4),
    { id: 'changes', label: 'Changes', optional: true },
  ];

  it('a coder at Changes: Build shows its commits only, even opened', () => {
    show({ step: 'changes', builder: 'running', commits: ['first'] }, 'words', WITH_CHANGES);
    fireEvent.click(screen.getByRole('button', { name: /Build/ }));
    expect(lines('Build')).toEqual(['first']);
    expect(lines('Changes')).toEqual(['Working on: words']);
  });
});
