import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Chat } from '@/client/features/chat/Chat';
import { MessageBox } from '@/client/features/write/MessageBox';
import { answeredMark, cardKey, ChatLineSchema, type ChatLine } from '@/shared';

afterEach(cleanup);
const ref = { project: '/p', thread: 't1' };
const e = (kind: ChatLine['kind'], text: string, shown = true, extra = {}): ChatLine => ({
  at: '2026-10-13T10:00:00Z',
  kind,
  text,
  shown,
  source: 'chat',
  ...extra,
});

describe('Thread', () => {
  it('hides tool work until you ask for details', () => {
    const entries = [e('you', 'go'), e('tool', 'Read — a.ts', false), e('agent', 'done')];
    render(
      <Chat
        title="t1"
        threadRef={ref}
        entries={entries}
        agentName="Claude"
        busy={false}
        post={vi.fn()}
      />,
    );
    expect(screen.queryByText('Read — a.ts')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /show details \(1 hidden\)/i }));
    expect(screen.getByText('Read — a.ts')).toBeTruthy();
  });

  it('turns entry buttons into messages to the host', () => {
    const post = vi.fn();
    const approval = e('approval', 'Start the coder? (y/n)', true, {
      actions: [{ kind: 'reply', label: 'Yes', value: 'yes' }],
    });
    const denied = e('approval', 'Not allowed yet: Write', true, {
      actions: [{ kind: 'allow', label: 'Allow Write and retry', value: 'Write' }],
    });
    const view = (entries: ChatLine[]) => (
      <Chat
        title="t1"
        threadRef={ref}
        entries={entries}
        agentName="Claude"
        busy={false}
        post={post}
      />
    );
    const { rerender } = render(view([approval, denied]));
    // One card at a time: the second waits until the first is answered.
    expect(screen.queryByRole('button', { name: 'Allow Write and retry' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(post).toHaveBeenNthCalledWith(1, { type: 'card-done', ...ref, card: cardKey(approval) });
    expect(post).toHaveBeenNthCalledWith(2, { type: 'send', ...ref, text: 'yes', button: true });
    rerender(view([approval, denied, answeredMark('2026-10-13T10:00:01Z', approval)]));
    fireEvent.click(screen.getByRole('button', { name: 'Allow Write and retry' }));
    expect(post).toHaveBeenCalledWith({ type: 'allow', ...ref, tool: 'Write' });
  });

  it('Open the app opens it and keeps the Done card open', () => {
    const post = vi.fn();
    const done = e('approval', 'Done.', true, {
      actions: [
        { kind: 'open-app', label: 'Open the app', value: 'http://localhost:4170' },
        { kind: 'push', label: 'Create the PR', value: 'T' },
      ],
    });
    render(
      <Chat
        title="t1"
        threadRef={ref}
        entries={[done]}
        agentName="Claude"
        busy={false}
        post={post}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open the app' }));
    expect(post).toHaveBeenCalledWith({ type: 'open-app', url: 'http://localhost:4170' });
    expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'card-done' }));
  });

  it('Open the plan opens it and keeps the plan card open', () => {
    const post = vi.fn();
    const plan = e('approval', 'Plan ready', true, {
      actions: [
        { kind: 'start', label: 'Build', value: 'T' },
        { kind: 'open-file', label: 'Open the plan', value: 'docs/plan.md' },
      ],
    });
    render(
      <Chat
        title="t1"
        threadRef={ref}
        entries={[plan]}
        agentName="Claude"
        busy={false}
        post={post}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open the plan' }));
    expect(post).toHaveBeenCalledWith({
      type: 'open-file',
      project: ref.project,
      path: 'docs/plan.md',
    });
    expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'card-done' }));
  });

  it('hides a card Elaia dropped because it no longer fits', () => {
    const old = e('approval', 'Old tool card', true, {
      actions: [{ kind: 'use-tool', label: 'Use it', value: 'x' }],
    });
    render(
      <Chat
        title="t1"
        threadRef={ref}
        entries={[old, answeredMark('2026-10-13T10:00:01Z', old, true), e('agent', 'next')]}
        agentName="Claude"
        busy={false}
        post={vi.fn()}
      />,
    );
    expect(screen.queryByText('Old tool card')).toBeNull();
    expect(screen.getByText('next')).toBeTruthy();
  });

  it('keeps the open card last, under newer agent text, and never shows a mark', () => {
    const card = e('approval', 'Merge it?', true, {
      actions: [{ kind: 'merge', label: 'Merge', value: 'h' }],
    });
    const old = e('approval', 'Set up?', true, {
      actions: [{ kind: 'setup', label: 'Set up', value: '/p' }],
    });
    const entries = [old, answeredMark('2026-10-13T10:00:01Z', old), card, e('agent', 'later')];
    const { container } = render(
      <Chat
        title="t1"
        threadRef={ref}
        entries={entries}
        agentName="Claude"
        busy={false}
        post={vi.fn()}
      />,
    );
    const text = container.querySelector('.thread-entries')?.textContent ?? '';
    expect(text.indexOf('later')).toBeLessThan(text.indexOf('Merge it?'));
    // The answered card stays where it was; its mark is not shown, even with details.
    expect(text.indexOf('Set up?')).toBeLessThan(text.indexOf('later'));
    expect(screen.queryByRole('button', { name: /show details/i })).toBeNull();
    expect(text).not.toContain('#');
  });

  it("folds a card's long part until you open it", () => {
    const card = e('approval', 'Merge it?', true, {
      more: '.mcp.json\n- MCP server db: `npx db`',
      actions: [{ kind: 'merge', label: 'Merge', value: 'h' }],
    });
    render(
      <Chat
        title="t1"
        threadRef={ref}
        entries={[card]}
        agentName="Claude"
        busy={false}
        post={vi.fn()}
      />,
    );
    expect(screen.queryByText(/MCP server db/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show the list' }));
    expect(screen.getByText(/MCP server db/)).toBeTruthy();
  });

  it('sends Run it and Cancel on a typed plugin command card with its id', () => {
    const post = vi.fn();
    const card = e('approval', 'Run this as the workflow tool plugin?', true, {
      actions: [
        { kind: 'run-plugin', label: 'Run it', value: 'c1' },
        { kind: 'not-run-plugin', label: 'Cancel', value: 'c1' },
      ],
    });
    render(
      <Chat
        title="project"
        threadRef={ref}
        entries={[card]}
        agentName="Claude"
        busy={false}
        post={post}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Run it' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(post).toHaveBeenCalledWith({ type: 'run-plugin', project: '/p', id: 'c1' });
    expect(post).toHaveBeenCalledWith({ type: 'not-run-plugin', project: '/p', id: 'c1' });
  });
});

describe('an old saved card', () => {
  it.each(['tool-answer', 'keep-rules', 'trust', 'not-trust', 'inspect-retry'])(
    'with only %s buttons: its words show, with no dead button',
    (kind) => {
      const old = ChatLineSchema.parse(
        e('approval', 'Old words', true, { actions: [{ kind, label: 'Press me', value: 'v' }] }),
      );
      const { container } = render(
        <Chat
          title="t1"
          threadRef={ref}
          entries={[old]}
          agentName="Claude"
          busy={false}
          post={vi.fn()}
        />,
      );
      expect(screen.getByText('Old words')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Press me' })).toBeNull();
      expect(container.querySelector('.entry-actions')).toBeNull();
    },
  );
});

describe('MessageBox', () => {
  it('in the main chat, asks for the next feature or epic', () => {
    render(<MessageBox threadRef={ref} busy={false} canClear post={vi.fn()} />);
    expect(screen.getByRole('textbox').getAttribute('placeholder')).toMatch(
      /^Tell me the next feature or epic\./,
    );
  });

  it('sends on Enter and clears the box', () => {
    const post = vi.fn();
    render(<MessageBox threadRef={ref} busy={false} post={post} />);
    const box = screen.getByRole('textbox') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'hello' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(post).toHaveBeenCalledWith({ type: 'send', ...ref, text: 'hello' });
    expect(box.value).toBe('');
  });

  it('keeps Shift+Enter as a new line', () => {
    const post = vi.fn();
    render(<MessageBox threadRef={ref} busy={false} post={post} />);
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter', shiftKey: true });
    expect(post).not.toHaveBeenCalled();
  });

  it('lets you send while the agent works, and offers Stop', () => {
    const post = vi.fn();
    render(<MessageBox threadRef={ref} busy={true} post={post} />);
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
        title="t1"
        threadRef={{ project: '/p', thread: 't1' }}
        entries={[e('agent', 'Some words to copy.')]}
        agentName="Claude"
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

// Show me (2026-10-31): under the agent's words and under a card, never under yours.
describe('Show me', () => {
  it("posts the message's text to draw it; your own lines have none", () => {
    const post = vi.fn();
    const entries = [e('you', 'go'), e('agent', 'The plan:\n1. a')];
    render(
      <Chat
        title="t1"
        threadRef={ref}
        entries={entries}
        agentName="Claude"
        busy={false}
        post={post}
      />,
    );
    const links = screen.getAllByRole('button', { name: 'Show me' });
    expect(links).toHaveLength(1);
    fireEvent.click(links[0]!);
    expect(post).toHaveBeenCalledWith({ type: 'show-me', ...ref, text: 'The plan:\n1. a' });
  });

  it('H2: a diagram that does not parse shows its text and one plain line', async () => {
    const broken = e('agent', '```mermaid\nflowchart LR\n  A --> ((((\n```');
    render(
      <Chat
        title="t1"
        threadRef={ref}
        entries={[broken]}
        agentName="Claude"
        busy={false}
        post={vi.fn()}
      />,
    );
    expect(await screen.findByText(/could not be drawn, so its text shows/)).toBeTruthy();
    expect(screen.getByText(/A --> \(\(\(\(/)).toBeTruthy();
  });
});
