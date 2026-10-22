import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectTree } from '@/webview/ProjectTree';
import { TicketFacts } from '@/webview/TicketFacts';
import type { ProjectState } from '@/shared';
import { makeTicket } from '../support/ticket';

afterEach(cleanup);

const project: ProjectState = {
  path: '/repos/frontline',
  name: 'frontline',
  tickets: [
    makeTicket({
      id: 't-ready',
      title: 'ready one',
      stage: 'ready',
      summary: 'ready for you  — clean',
    }),
    makeTicket({
      id: 't-stuck',
      title: 'stuck one',
      waitsForYou: 'x',
      summary: 'needs you  — x',
    }),
  ],
  tokens: [
    {
      ticket: 't-ready',
      runs: 3,
      durationMs: 1000,
      tokensIn: 1200,
      tokensOut: 48000,
      tokensCacheRead: 2_500_000,
    },
  ],
  chatTokens: {},
  epics: [],
  error: null,
};

describe('ProjectTree', () => {
  it('lists the project chat and each ticket with its status', () => {
    const onSelect = vi.fn();
    render(
      <ProjectTree
        projects={[project]}
        selected={null}
        busy={[]}
        post={vi.fn()}
        onSelect={onSelect}
      />,
    );
    expect(screen.getByText('Project chat')).toBeTruthy();
    expect(screen.getByTitle('ready for you')).toBeTruthy();
    expect(screen.getByTitle('needs you')).toBeTruthy();
    fireEvent.click(screen.getByText('stuck one'));
    expect(onSelect).toHaveBeenCalledWith({ project: '/repos/frontline', thread: 't-stuck' });
  });

  it('under a ticket with a worktree: the links Open diff and Open worktree', () => {
    const post = vi.fn();
    const withWorktree = {
      ...project,
      tickets: [
        makeTicket({ id: 't-wt', title: 'has a worktree', worktree: '/wt/t-wt' }),
        makeTicket({ id: 't-none', title: 'no worktree yet', worktree: null }),
      ],
    };
    render(
      <ProjectTree
        projects={[withWorktree]}
        selected={null}
        busy={[]}
        post={post}
        onSelect={vi.fn()}
      />,
    );
    const diff = screen.getAllByRole('button', { name: 'Open diff' });
    const folder = screen.getAllByRole('button', { name: 'Open worktree' });
    expect(diff).toHaveLength(1);
    expect(folder).toHaveLength(1);
    expect(diff[0]?.className).toContain('link');
    fireEvent.click(diff[0]!);
    expect(post).toHaveBeenCalledWith({ type: 'open-diff', project: project.path, ticket: 't-wt' });
    fireEvent.click(folder[0]!);
    expect(post).toHaveBeenCalledWith({
      type: 'open-folder',
      project: project.path,
      ticket: 't-wt',
    });
  });

  it('shows the links under an epic ticket with a worktree too', () => {
    const live = makeTicket({ id: 't-epic', title: 'in an epic', worktree: '/wt/t-epic' });
    const inEpic = {
      ...project,
      tickets: [live],
      epics: [
        {
          slug: 'polish',
          title: 'Polish',
          status: 'running',
          tickets: [{ key: 'a', title: 'in an epic', ticketId: 't-epic', state: 'running' }],
        },
      ],
    };
    render(
      <ProjectTree
        projects={[inEpic]}
        selected={null}
        busy={[]}
        post={vi.fn()}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Open diff' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open worktree' })).toBeTruthy();
  });

  it('adds a project', () => {
    const post = vi.fn();
    render(<ProjectTree projects={[]} selected={null} busy={[]} post={post} onSelect={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add project' }));
    expect(post).toHaveBeenCalledWith({ type: 'add-project' });
  });
});

describe('TicketFacts', () => {
  it('shows stage, QA per criterion and tokens including cache', () => {
    const ticket = makeTicket({
      id: 't-ready',
      criteria: [
        { id: 'AC-1', text: 'export works' },
        { id: 'AC-2', text: 'empty file' },
      ],
      qa: {
        state: 'running',
        results: [{ id: 'AC-1', result: 'pass', evidence: 'ok' }],
      },
    });
    render(
      <TicketFacts
        project={project}
        ticket={ticket}
        threadRef={{ project: project.path, thread: 't-ready' }}
      />,
    );
    expect(screen.getByText('planned')).toBeTruthy();
    expect(screen.getByText(/AC-1/).textContent).toContain('✅');
    expect(screen.getByText(/AC-2/).textContent).toContain('○');
    fireEvent.click(screen.getByRole('button', { name: /Tokens/ }));
    expect(screen.getByText('2.5M')).toBeTruthy();
  });

  it('has no Next step button: the chat holds every button', () => {
    render(
      <TicketFacts
        project={project}
        ticket={makeTicket({ id: 't-ready', worktree: '/wt/t-ready' })}
        threadRef={{ project: project.path, thread: 't-ready' }}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Next step' })).toBeNull();
  });
});
