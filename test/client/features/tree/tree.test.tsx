import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectTree } from '@/client/features/tree/Tree';
import { RightColumn } from '@/client/features/rightColumn/RightColumn';
import { SETTINGS_PAGE, type EpicView, type ProjectState } from '@/shared';
import { makeTicket } from '../../../support/ticket';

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
    render(<ProjectTree projects={[project]} selected={null} post={vi.fn()} onSelect={onSelect} />);
    expect(screen.getByText('Project chat')).toBeTruthy();
    expect(screen.getByTitle('ready for you')).toBeTruthy();
    expect(screen.getByTitle('needs you')).toBeTruthy();
    fireEvent.click(screen.getByText('Ticket: stuck one'));
    expect(onSelect).toHaveBeenCalledWith({ project: '/repos/frontline', thread: 't-stuck' });
  });

  it('opens Settings from a ⚙ in the project line, with no words', () => {
    const onSelect = vi.fn();
    render(<ProjectTree projects={[project]} selected={null} post={vi.fn()} onSelect={onSelect} />);
    expect(screen.queryByText('Settings')).toBeNull();
    const button = screen.getByRole('button', { name: 'Settings' });
    expect(button.closest('.tree-project-header')).toBeTruthy();
    fireEvent.click(button);
    expect(onSelect).toHaveBeenCalledWith({ project: '/repos/frontline', thread: SETTINGS_PAGE });
  });

  it('adds a project', () => {
    const post = vi.fn();
    render(<ProjectTree projects={[]} selected={null} post={post} onSelect={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add project' }));
    expect(post).toHaveBeenCalledWith({ type: 'add-project' });
  });
});

describe('plain chats in the tree', () => {
  const withChats: ProjectState = {
    ...project,
    chats: [{ thread: 'chat-1', title: 'why is it slow' }],
  };
  const ref = { project: project.path, thread: 'chat-1' };

  it('+ New chat opens in the project of the chat you are on, else the first project', () => {
    const other = { ...project, path: '/repos/other', name: 'other' };
    const post = vi.fn();
    const onSelect = vi.fn();
    const projects = [project, other];
    const { rerender } = render(
      <ProjectTree projects={projects} selected={null} post={post} onSelect={onSelect} />,
    );
    fireEvent.click(screen.getByRole('button', { name: '+ New chat' }));
    expect(post).toHaveBeenLastCalledWith({ type: 'new-chat', project: project.path });
    const on = { project: other.path, thread: 'main' };
    rerender(<ProjectTree projects={projects} selected={on} post={post} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: '+ New chat' }));
    expect(post).toHaveBeenLastCalledWith({ type: 'new-chat', project: other.path });
  });

  it('no project: no + New chat, since a chat needs a project to run in', () => {
    render(<ProjectTree projects={[]} selected={null} post={vi.fn()} onSelect={vi.fn()} />);
    expect(screen.queryByRole('button', { name: '+ New chat' })).toBeNull();
  });

  it('a plain chat has its own icon, not the one of the project chat', () => {
    render(
      <ProjectTree projects={[withChats]} selected={null} post={vi.fn()} onSelect={vi.fn()} />,
    );
    const icon = (name: string) =>
      screen.getByText(name).closest('.tree-row')?.querySelector('[role="img"]');
    expect(icon('Chat: why is it slow')?.getAttribute('aria-label')).toBe('chat');
    expect(icon('Project chat')?.getAttribute('aria-label')).toBe('main chat');
  });

  it('+ New chat and the chats sit above the projects, not inside one', () => {
    render(
      <ProjectTree projects={[withChats]} selected={null} post={vi.fn()} onSelect={vi.fn()} />,
    );
    const link = screen.getByRole('button', { name: '+ New chat' });
    const chat = screen.getByText('Chat: why is it slow');
    const projectBox = document.querySelector('.tree-project') as HTMLElement;
    expect(link.compareDocumentPosition(projectBox)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(chat.compareDocumentPosition(projectBox)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(projectBox.textContent).not.toContain('+');
  });

  it('shows each chat by its name, and a click opens it', () => {
    const onSelect = vi.fn();
    render(
      <ProjectTree projects={[withChats]} selected={null} post={vi.fn()} onSelect={onSelect} />,
    );
    fireEvent.click(screen.getByText('Chat: why is it slow'));
    expect(onSelect).toHaveBeenCalledWith(ref);
  });

  it('× deletes that chat, and does not open it', () => {
    const post = vi.fn();
    const onSelect = vi.fn();
    render(<ProjectTree projects={[withChats]} selected={null} post={post} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete this chat' }));
    expect(post).toHaveBeenCalledWith({ type: 'delete-chat', ...ref });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('✎ renames a chat: only its name is edited, Enter saves, Esc keeps the old one', () => {
    const post = vi.fn();
    const onSelect = vi.fn();
    render(<ProjectTree projects={[withChats]} selected={null} post={post} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: 'Rename this chat' }));
    const box = screen.getByRole('textbox', { name: 'Chat name' }) as HTMLInputElement;
    expect(box.value).toBe('why is it slow');
    fireEvent.change(box, { target: { value: 'Speed of the map' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(post).toHaveBeenCalledWith({ type: 'rename-chat', ...ref, title: 'Speed of the map' });
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Rename this chat' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Chat name' }), {
      target: { value: 'dropped' },
    });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Chat name' }), { key: 'Escape' });
    expect(post).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Chat: why is it slow')).toBeTruthy();
  });

  it('only plain chats have a × of their own', () => {
    render(<ProjectTree projects={[project]} selected={null} post={vi.fn()} onSelect={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Delete this chat' })).toBeNull();
  });
});

describe('an epic folds its tickets', () => {
  const live = makeTicket({ id: 't-1', title: 'first ticket', summary: 'x' });
  const epic = (tickets: EpicView['tickets']): EpicView => ({
    slug: 'polish',
    title: 'Polish',
    status: 'approved',
    tickets,
  });
  const one = [{ key: 'a', title: 'first ticket', ticketId: 't-1', state: 'started' }];
  const show = (tickets: EpicView['tickets']) =>
    render(
      <ProjectTree
        projects={[{ ...project, tickets: [live], epics: [epic(tickets)] }]}
        selected={null}
        post={vi.fn()}
        onSelect={vi.fn()}
      />,
    );

  it('starts open; the arrow hides its tickets, and shows them again', () => {
    show(one);
    expect(screen.getByText('Ticket: first ticket')).toBeTruthy();
    const arrow = () => screen.getByRole('button', { name: 'Show or hide the tickets of Polish' });
    expect(arrow().getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(arrow());
    expect(screen.queryByText('Ticket: first ticket')).toBeNull();
    expect(arrow().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(arrow());
    expect(screen.getByText('Ticket: first ticket')).toBeTruthy();
  });

  it('the epic row itself still shows when folded', () => {
    show(one);
    fireEvent.click(screen.getByRole('button', { name: 'Show or hide the tickets of Polish' }));
    expect(screen.getByText('Epic: Polish')).toBeTruthy();
  });

  it('its tickets come right after the epic row, which the indent in the styles counts on', () => {
    show(one);
    const row = screen.getByText('Ticket: first ticket').closest('.tree-row') as HTMLElement;
    expect(row.parentElement?.className).toBe('tree-epic');
    expect(row.previousElementSibling?.className).toBe('tree-epic-head');
  });

  it('an epic with no tickets has no arrow', () => {
    show([]);
    expect(screen.queryByRole('button', { name: /Show or hide/ })).toBeNull();
  });
});

describe('RightColumn', () => {
  it('shows tokens including cache', () => {
    const ticket = makeTicket({ id: 't-ready' });
    render(
      <RightColumn
        project={project}
        ticket={ticket}
        threadRef={{ project: project.path, thread: 't-ready' }}
        post={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Tokens/ }));
    expect(screen.getByText('2.5M')).toBeTruthy();
  });

  it('has no Next step button: the chat holds every button', () => {
    render(
      <RightColumn
        project={project}
        ticket={makeTicket({ id: 't-ready', worktree: '/wt/t-ready' })}
        threadRef={{ project: project.path, thread: 't-ready' }}
        post={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Next step' })).toBeNull();
  });
});
