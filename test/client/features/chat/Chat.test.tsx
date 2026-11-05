import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { barOf } from '@/client/features/chatBar/ChatBar';
import { Chat } from '@/client/features/chat/Chat';
import { MessageBox } from '@/client/features/write/MessageBox';
import { ChatLineSchema, type ChatLine } from '@/shared';

afterEach(cleanup);
const ref = { project: '/p', thread: 't1' };
const bar = barOf({ projects: [], busy: [] }, ref);
const e = (kind: ChatLine['kind'], text: string, shown = true, extra = {}): ChatLine => ({
  at: '2026-10-13T10:00:00Z',
  kind,
  text,
  shown,
  source: 'chat',
  ...extra,
});

describe('Thread', () => {
  it('names the agent: the one picked now, or the one that wrote a reply', () => {
    const entries = [
      e('agent', 'old', true, { agent: 'Claude' }),
      e('you', 'hi'),
      e('agent', 'new'),
    ];
    render(
      <Chat
        bar={bar}
        title="t1"
        threadRef={ref}
        entries={entries}
        busy
        agentName="Copilot"
        post={vi.fn()}
      />,
    );
    expect(screen.getByText('Copilot is working…')).toBeTruthy();
    expect(screen.getAllByText('Claude')).toHaveLength(1);
    expect(screen.getAllByText('Copilot')).toHaveLength(1);
  });

  it('hides tool work until you ask for details', () => {
    const entries = [e('you', 'go'), e('tool', 'Read — a.ts', false), e('agent', 'done')];
    render(
      <Chat bar={bar} title="t1" threadRef={ref} entries={entries} busy={false} post={vi.fn()} />,
    );
    expect(screen.queryByText('Read — a.ts')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /show details \(1 hidden\)/i }));
    expect(screen.getByText('Read — a.ts')).toBeTruthy();
  });

  it('a line with a link to another chat shows it, and a click opens that chat', () => {
    const post = vi.fn();
    const made = e('progress', 'Epic made', true, {
      actions: [{ kind: 'open', label: 'Open epic chat', value: 'epic-x' }],
    });
    render(<Chat bar={bar} title="t1" threadRef={ref} entries={[made]} busy={false} post={post} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open epic chat' }));
    expect(post).toHaveBeenCalledWith({ type: 'show-thread', project: '/p', thread: 'epic-x' });
  });

  it('the small tool lines stay in the chat', () => {
    const line = { ...e('progress', 'Build done: 2 commits.'), source: 'tool' as const };
    render(
      <Chat bar={bar} title="t1" threadRef={ref} entries={[line]} busy={false} post={vi.fn()} />,
    );
    expect(screen.getByText(/Build done: 2 commits\./)).toBeTruthy();
  });
});

// A saved card from before the buttons moved to the right column.
describe('an old saved chat', () => {
  const saved = (kind: string, label: string, extra = {}) =>
    ChatLineSchema.parse(
      e('approval', `Old card ${label}`, true, {
        actions: [{ kind, label, value: 'T' }],
        ...extra,
      }),
    );
  const oldLines = [
    e('agent', 'Before the card'),
    saved('push', 'Create the PR', { card: 'done' }),
    e('answered', '123#abc', false),
    saved('merge', 'Merge it', { card: 'pushed' }),
    e('dropped', '456#def', false),
    saved('start', 'Build', { card: 'plan:1' }),
    saved('trust', 'Trust it'),
    e('question', 'Which one?', true, { actions: [{ kind: 'reply', label: 'A', value: 'A' }] }),
    { ...e('needs-you', 'Needs you: the review failed.'), source: 'tool' as const },
    e('error', 'No coder agent is set.', true, {
      actions: [{ kind: 'start', label: 'Try again', value: 'T' }],
    }),
    e('agent', 'After the card'),
  ];
  const show = (first: ChatLine[] = []) =>
    render(
      <Chat
        bar={bar}
        title="t1"
        threadRef={ref}
        entries={[...first, ...oldLines]}
        busy={false}
        post={vi.fn()}
      />,
    );

  it('shows no old card and no button of one; the rest of the chat shows normally', () => {
    const { container } = show();
    expect(container.querySelector('.thread-entries')?.textContent).not.toContain('Old card');
    for (const name of ['Create the PR', 'Merge it', 'Build', 'Trust it', 'A', 'Try again'])
      expect(screen.queryByRole('button', { name })).toBeNull();
    expect(container.querySelector('.entry-actions')).toBeNull();
    expect(screen.getByText('Before the card')).toBeTruthy();
    expect(screen.getByText('Which one?')).toBeTruthy();
    expect(screen.getByText(/Needs you: the review failed\./)).toBeTruthy();
    expect(screen.getByText('After the card')).toBeTruthy();
  });

  it('holds nothing: the lines stay in order, with nothing moved to the end', () => {
    const { container } = show();
    const text = container.querySelector('.thread-entries')?.textContent ?? '';
    expect(text.indexOf('Before the card')).toBeLessThan(text.indexOf('Which one?'));
    expect(text.indexOf('Which one?')).toBeLessThan(text.indexOf('After the card'));
  });

  it('old cards and their marks stay hidden with details on, and count for nothing', () => {
    const { container } = show([e('tool', 'Read — a.ts', false)]);
    const toggle = screen.getByRole('button', { name: /show details \(1 hidden\)/i });
    fireEvent.click(toggle);
    const text = container.querySelector('.thread-entries')?.textContent ?? '';
    expect(text).toContain('Read — a.ts');
    expect(text).not.toContain('Old card');
    expect(text).not.toContain('123#abc');
    expect(text).not.toContain('456#def');
  });
});

describe('MessageBox', () => {
  it('in the main chat, asks for the next feature or epic', () => {
    render(<MessageBox bar={bar} threadRef={ref} busy={false} canClear post={vi.fn()} />);
    expect(screen.getByRole('textbox').getAttribute('placeholder')).toMatch(
      /^Tell me the next feature or epic\./,
    );
  });

  it('sends on Enter and clears the box', () => {
    const post = vi.fn();
    render(<MessageBox bar={bar} threadRef={ref} busy={false} post={post} />);
    const box = screen.getByRole('textbox') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'hello' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(post).toHaveBeenCalledWith({ type: 'send', ...ref, text: 'hello' });
    expect(box.value).toBe('');
  });

  it('keeps Shift+Enter as a new line', () => {
    const post = vi.fn();
    render(<MessageBox bar={bar} threadRef={ref} busy={false} post={post} />);
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter', shiftKey: true });
    expect(post).not.toHaveBeenCalled();
  });

  it('lets you send while the agent works, and offers Stop', () => {
    const post = vi.fn();
    render(<MessageBox bar={bar} threadRef={ref} busy={true} post={post} />);
    const box = screen.getByRole('textbox') as HTMLTextAreaElement;
    expect(box.disabled).toBe(false);
    fireEvent.change(box, { target: { value: 'and also this' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(post).toHaveBeenCalledWith({ type: 'send', ...ref, text: 'and also this' });
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(post).toHaveBeenCalledWith({ type: 'stop', ...ref });
  });
});

describe('copying chat text', () => {
  it('pressing on the chat text takes focus out of the box, so a copy keeps the selection', () => {
    render(
      <Chat
        bar={bar}
        title="t1"
        threadRef={{ project: '/p', thread: 't1' }}
        entries={[e('agent', 'Some words to copy.')]}
        busy={false}
        post={vi.fn()}
      />,
    );
    const box = screen.getByRole('textbox');
    box.focus();
    expect(document.activeElement).toBe(box);
    fireEvent.mouseDown(screen.getByText('Some words to copy.'));
    expect(document.activeElement).not.toBe(box);
  });
});

describe('a picture in the chat', () => {
  it('a message offers no link of its own under it, even on hover', () => {
    const entries = [e('you', 'go'), e('agent', 'The plan:\n1. a')];
    render(
      <Chat bar={bar} title="t1" threadRef={ref} entries={entries} busy={false} post={vi.fn()} />,
    );
    expect(document.querySelector('.message button')).toBeNull();
    expect(screen.queryByText('Show me')).toBeNull();
  });

  it('H2: a diagram that does not parse shows its text and one plain line', async () => {
    const broken = e('agent', '```mermaid\nflowchart LR\n  A --> ((((\n```');
    render(
      <Chat bar={bar} title="t1" threadRef={ref} entries={[broken]} busy={false} post={vi.fn()} />,
    );
    expect(await screen.findByText(/could not be drawn, so its text shows/)).toBeTruthy();
    expect(screen.getByText(/A --> \(\(\(\(/)).toBeTruthy();
  });
});
