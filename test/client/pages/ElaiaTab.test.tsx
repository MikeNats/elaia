import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { chatKey, type ToClient } from '@/shared';
import { makeTicket } from '../../support/ticket';

const postMessage = vi.fn();
let App: typeof import('@/client/pages/ElaiaTab').ElaiaTab;

beforeAll(async () => {
  // What VS Code gives a webview. Set before the app first asks for it.
  (globalThis as Record<string, unknown>).acquireVsCodeApi = () => ({
    postMessage,
    getState: () => null,
    setState: () => undefined,
  });
  ({ ElaiaTab: App } = await import('@/client/pages/ElaiaTab'));
});
afterEach(cleanup);

function fromHost(message: ToClient) {
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data: message }));
  });
}

describe('App', () => {
  it('says hello to the host, and opens the thread the sidebar asks for', () => {
    render(<App />);
    expect(postMessage).toHaveBeenCalledWith({ type: 'ready' });

    const ticket = makeTicket({ id: 't1', title: 'add csv export' });
    fromHost({
      type: 'snapshot',
      snapshot: {
        projects: [
          {
            path: '/r/frontline',
            name: 'frontline',
            tickets: [ticket],
            tokens: [],
            chatTokens: {},
            epics: [],
            error: null,
          },
        ],

        busy: [],
      },
    });
    // The tree is in the sidebar now: a click there reaches the panel as "focus".
    fromHost({ type: 'focus', ref: { project: '/r/frontline', thread: 't1' } });
    expect(postMessage).toHaveBeenCalledWith({
      type: 'open-thread',
      project: '/r/frontline',
      thread: 't1',
    });

    fromHost({
      type: 'thread',
      ref: { project: '/r/frontline', thread: 't1' },
      entries: [{ at: 'x', kind: 'progress', text: 'Coder started', shown: true, source: 'tool' }],
    });
    expect(screen.getByText('Coder started')).toBeTruthy();
    expect(screen.getByText('frontline › Ticket: add csv export')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Tokens/ })).toBeTruthy();
  });

  it('a chat from + New chat has no project in its title', () => {
    render(<App />);
    const ref = { project: '/r/frontline', thread: 'chat-1' };
    fromHost({
      type: 'snapshot',
      snapshot: {
        projects: [
          {
            path: ref.project,
            name: 'frontline',
            tickets: [],
            tokens: [],
            chatTokens: {},
            epics: [],
            chats: [{ thread: 'chat-1', title: 'New chat' }],
            error: null,
          },
        ],
        busy: [],
      },
    });
    fromHost({ type: 'focus', ref });
    expect(screen.getByText('Chat: New chat')).toBeTruthy();
    expect(screen.queryByText(/frontline ›/)).toBeNull();
  });

  it('the right column shows the buttons of the chat on screen, and a click posts its message', () => {
    render(<App />);
    const ref = { project: '/r/frontline', thread: 't1' };
    const key = chatKey(ref);
    const ticket = makeTicket({ id: 't1', title: 'add csv export', started: false });
    const project = {
      path: ref.project,
      name: 'frontline',
      tickets: [ticket],
      tokens: [],
      chatTokens: {},
      epics: [],
      error: null,
    };
    const build = { kind: 'start' as const, label: 'Build', value: 't1' };
    const says = ['Plan ready: add csv export'];
    fromHost({ type: 'focus', ref });
    fromHost({
      type: 'snapshot',
      snapshot: {
        projects: [project],
        busy: [],
        buttons: { [key]: { says, buttons: [build], links: [] } },
      },
    });
    const right = document.querySelector('aside.right') as HTMLElement;
    fireEvent.click(within(right).getByRole('button', { name: 'Build' }));
    expect(postMessage).toHaveBeenCalledWith({
      type: 'start-ticket',
      project: ref.project,
      ticket: 't1',
    });
    // The chat in the middle holds no button of it.
    const center = document.querySelector('main.center') as HTMLElement;
    expect(within(center).queryByRole('button', { name: 'Build' })).toBeNull();
    // While the chat is busy the host sends no buttons: the words stay, the press goes.
    fromHost({
      type: 'snapshot',
      snapshot: {
        projects: [project],
        busy: [key],
        buttons: { [key]: { says, buttons: [], links: [] } },
      },
    });
    expect(within(right).queryByRole('button', { name: 'Build' })).toBeNull();
    expect(within(right).getByText('Plan ready: add csv export')).toBeTruthy();
  });

  it('new buttons bring back a right column you closed', () => {
    render(<App />);
    const ref = { project: '/r/frontline', thread: 't1' };
    const project = {
      path: ref.project,
      name: 'frontline',
      tickets: [makeTicket({ id: 't1' })],
      tokens: [],
      chatTokens: {},
      epics: [],
      error: null,
    };
    fromHost({ type: 'focus', ref });
    fromHost({ type: 'snapshot', snapshot: { projects: [project], busy: [] } });
    const right = document.querySelector('aside.right') as HTMLElement;
    fireEvent.click(screen.getByRole('button', { name: 'Hide the ticket panel' }));
    expect(right.hasAttribute('inert')).toBe(true);
    const close = { kind: 'close' as const, label: 'Close ticket', value: 't1' };
    fromHost({
      type: 'snapshot',
      snapshot: {
        projects: [project],
        busy: [],
        buttons: { [chatKey(ref)]: { says: [], buttons: [close], links: [] } },
      },
    });
    expect(right.hasAttribute('inert')).toBe(false);
  });

  it('shows an error from the host until you dismiss it', () => {
    render(<App />);
    fromHost({ type: 'error', text: 'faketool was not found' });
    expect(screen.getByRole('alert').textContent).toContain('faketool was not found');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
