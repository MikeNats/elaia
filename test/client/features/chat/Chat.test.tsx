import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
    fireEvent.click(screen.getByRole('button', { name: /show history \(1\)/i }));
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
    const toggle = screen.getByRole('button', { name: /show history \(1\)/i });
    fireEvent.click(toggle);
    const text = container.querySelector('.thread-entries')?.textContent ?? '';
    expect(text).toContain('Read — a.ts');
    expect(text).not.toContain('Old card');
    expect(text).not.toContain('123#abc');
    expect(text).not.toContain('456#def');
  });
});

describe('MessageBox', () => {
  it('each chat keeps its own unsent words: another chat starts empty, and they come back', () => {
    const other = { project: '/p', thread: 't2' };
    const view = (r: typeof ref) => (
      <Chat bar={bar} title="t" threadRef={r} entries={[]} busy={false} post={vi.fn()} />
    );
    const { rerender } = render(view(ref));
    const box = () => screen.getByRole('textbox') as HTMLTextAreaElement;
    fireEvent.change(box(), { target: { value: 'not sent yet' } });
    rerender(view(other));
    expect(box().value).toBe('');
    rerender(view(ref));
    expect(box().value).toBe('not sent yet');
  });

  it('🎤 words that arrive after you moved to another chat wait in their own chat', () => {
    const other = { project: '/p', thread: 't2' };
    const view = (r: typeof ref) => (
      <Chat bar={bar} title="t" threadRef={r} entries={[]} busy={false} post={vi.fn()} />
    );
    const { rerender } = render(view(ref));
    rerender(view(other));
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', { data: { type: 'voice', ref, state: 'idle', text: 'hello' } }),
      );
    });
    const box = () => screen.getByRole('textbox') as HTMLTextAreaElement;
    expect(box().value).toBe('');
    rerender(view(ref));
    expect(box().value).toBe('hello');
  });

  it('while the agent works, Clear still says on hover why it waits, and does nothing', () => {
    const post = vi.fn();
    render(<MessageBox bar={bar} threadRef={ref} busy canClear post={post} />);
    const clear = screen.getByRole('button', { name: 'Clear' });
    expect(clear.getAttribute('title')).toBe(
      'Clear waits until the agent stops. Wait, or press Stop.',
    );
    expect(clear.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(clear);
    expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'clear-chat' }));
  });

  it('Clear says on hover what it does', () => {
    render(<MessageBox bar={bar} threadRef={ref} busy={false} canClear post={vi.fn()} />);
    const clear = screen.getByRole('button', { name: 'Clear' });
    expect(clear.getAttribute('title')).toBe(
      'Start a fresh agent that forgets this chat. The screen starts empty; old messages stay saved.',
    );
  });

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

  it('a code block has a Copy button at its right; it copies the code, without the last new line', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const text =
      'Your part is `one command`:\n\n```\nDEPLOY_MAX_COMMITS=400 ./run deploy minor\n```';
    render(
      <Chat
        bar={bar}
        title="t1"
        threadRef={ref}
        entries={[e('agent', text)]}
        busy={false}
        post={vi.fn()}
      />,
    );
    const copy = screen.getByRole('button', { name: 'Copy' });
    fireEvent.click(copy);
    expect(writeText).toHaveBeenCalledWith('DEPLOY_MAX_COMMITS=400 ./run deploy minor');
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
    // Code inside a sentence gets no button.
    expect(screen.getAllByRole('button', { name: /^Cop/ })).toHaveLength(1);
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

describe('one question, one answer', () => {
  const T = { turn: 'T1' };
  const chat = (entries: ChatLine[], extra: Partial<Parameters<typeof Chat>[0]> = {}) =>
    render(
      <Chat
        bar={bar}
        title="t1"
        threadRef={ref}
        entries={entries}
        busy={false}
        post={vi.fn()}
        {...extra}
      />,
    );
  const working = () => document.querySelector('.working') as HTMLElement;
  // The words that show as messages: yours and the answer, never the working line.
  const messages = () => [...document.querySelectorAll('.message')].map((m) => m.textContent);
  // The earlier words of an answer: one grey line each.
  const notes = () =>
    [...document.querySelectorAll('.note-line .note-text')].map((m) => m.textContent);
  const panel = () => screen.queryByRole('region', { name: 'Helpers working' });
  it('an answer from a new turn (after a helper finished) is its own message, with its own head', () => {
    chat([
      e('you', 'where does the rule check live?'),
      e('agent', 'In the new tool.', true, { turn: 'T1' }),
      e('agent', 'The research is done.', true, { turn: 'T2', at: '2026-10-13T10:05:00Z' }),
    ]);
    const heads = [...document.querySelectorAll('.message-agent .message-head')];
    expect(heads).toHaveLength(2);
    expect(document.querySelectorAll('.message-agent.continued')).toHaveLength(0);
  });

  const helper = {
    id: 'toolu_1',
    about: 'Research days',
    doing: 'Running B',
    steps: ['Running A', 'Running B'],
  };

  it("a turn's earlier words stay in place as one grey line; only the last is a card", () => {
    chat([
      e('you', 'go'),
      e('agent', '**Looking** at the code.\nMore words.', true, T),
      e('tool', 'Read — a.ts', false, T),
      e('agent', 'The answer.', true, T),
    ]);
    expect(notes()).toEqual(['Looking at the code.']);
    // The card after the grey line has its own name line: a new message, not the one before.
    expect(messages()).toHaveLength(2);
    expect(messages()[1]).toMatch(/^Claude.*The answer\.$/);
    fireEvent.click(screen.getByRole('button', { name: /show history \(2\)/i }));
    expect(notes()).toEqual([]);
    expect(messages().join()).toContain('More words.');
  });

  it('old lines, with no turn, all show as before', () => {
    chat([e('you', 'go'), e('agent', 'first'), e('agent', 'second')]);
    expect(screen.getByText('first')).toBeTruthy();
    expect(screen.getByText('second')).toBeTruthy();
  });

  it('while it works, words turn into a grey line in place once a tool runs after them', () => {
    chat(
      [
        e('you', 'go'),
        e('agent', 'Looking at the code.', true, T),
        e('tool', 'Read — a.ts', false, T),
      ],
      { busy: true },
    );
    expect(messages().join()).not.toContain('Looking at the code.');
    expect(notes()).toEqual(['Looking at the code.']);
    expect(working().textContent).toBe('Claude is working…Reading a file');
    expect(panel()).toBeNull();
  });

  it('a new message: "is working…" shows no note of the answer before', () => {
    chat(
      [
        e('you', 'first'),
        e('agent', 'Old note.', true, T),
        e('tool', 'Read — a.ts', false, T),
        e('agent', 'Old answer.', true, T),
        e('you', 'second'),
      ],
      { busy: true },
    );
    expect(working().textContent).toBe('Claude is working…');
  });

  it('the words being typed show in the chat as the answer', () => {
    const typing = { turn: 'T1', at: '2026-10-13T10:00:05Z', text: 'The ans' };
    chat([e('you', 'go'), e('agent', 'Looking at the code.', true, T)], { busy: true, typing });
    expect(messages().join()).toContain('The ans');
    expect(messages().join()).not.toContain('Looking at the code.');
    expect(notes()).toEqual(['Looking at the code.']);
  });

  it('the box over the message box holds only helpers: each one, its step, every step', () => {
    chat([e('you', 'go'), e('agent', 'Note.', true, T), e('tool', 'Read — a', false, T)], {
      busy: true,
      bar: { ...bar, agents: [helper] },
    });
    const box = panel()!;
    expect(box.textContent).not.toContain('Note.');
    expect(box.textContent).not.toContain('is working');
    const line = within(box).getByRole('button', { name: /Research days/ });
    expect(line.textContent).toContain('Running B');
    expect(within(box).queryByText('Running A')).toBeNull();
    fireEvent.click(line);
    expect(within(box).getByText('Running A')).toBeTruthy();
  });

  it("a helper's long list of steps sits in its own scroll box, none left out", () => {
    const steps = Array.from({ length: 40 }, (_, i) => `Step ${i + 1}`);
    chat([e('you', 'go')], { busy: true, bar: { ...bar, agents: [{ ...helper, steps }] } });
    fireEvent.click(within(panel()!).getByRole('button', { name: /Research days/ }));
    const own = within(panel()!).getByLabelText('Its steps');
    expect(own.className).toContain('helper-steps');
    expect(within(own).getAllByRole('listitem')).toHaveLength(40);
  });

  it('the box folds to one line, and is gone once no helper runs', () => {
    const entries = [e('you', 'go')];
    const { rerender } = chat(entries, { busy: true, bar: { ...bar, agents: [helper] } });
    const head = within(panel()!).getByRole('button', { name: /1 helper working/ });
    fireEvent.click(head);
    expect(head.getAttribute('aria-expanded')).toBe('false');
    expect(within(panel()!).queryByText('Research days')).toBeNull();
    rerender(<Chat bar={bar} title="t1" threadRef={ref} entries={entries} busy post={vi.fn()} />);
    expect(panel()).toBeNull();
  });
});
