import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Thread } from '@/webview/Thread';
import { MessageBox } from '@/webview/MessageBox';
import { answeredMark, cardKey, type ThreadEntry } from '@/shared';

afterEach(cleanup);
const ref = { project: '/p', thread: 't1' };
const e = (kind: ThreadEntry['kind'], text: string, shown = true, extra = {}): ThreadEntry => ({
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
      <Thread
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
    const view = (entries: ThreadEntry[]) => (
      <Thread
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
    expect(post).toHaveBeenNthCalledWith(2, { type: 'send', ...ref, text: 'yes' });
    rerender(view([approval, denied, answeredMark('2026-10-13T10:00:01Z', approval)]));
    fireEvent.click(screen.getByRole('button', { name: 'Allow Write and retry' }));
    expect(post).toHaveBeenCalledWith({ type: 'allow', ...ref, tool: 'Write' });
  });

  it('hides the bottom bar while a card is open, so Start shows once', () => {
    const start = { kind: 'start' as const, label: 'Start the coder', value: 'T' };
    const plan = e('approval', 'Plan ready', true, { actions: [start] });
    const next = { text: 'The plan is written.', actions: [start] };
    const view = (entries: ThreadEntry[]) => (
      <Thread
        title="t1"
        threadRef={ref}
        entries={entries}
        agentName="Claude"
        busy={false}
        next={next}
        post={vi.fn()}
      />
    );
    const { rerender } = render(view([plan]));
    expect(screen.getAllByRole('button', { name: 'Start the coder' })).toHaveLength(1);
    expect(screen.queryByText('The plan is written.')).toBeNull();
    rerender(view([plan, answeredMark('2026-10-13T10:00:01Z', plan)]));
    expect(screen.getByText('The plan is written.')).toBeTruthy();
  });

  it('hides a card Elaia dropped because it no longer fits', () => {
    const old = e('approval', 'Old tool card', true, {
      actions: [{ kind: 'use-tool', label: 'Use it', value: 'x' }],
    });
    render(
      <Thread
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
    const card = e('approval', 'Trust it?', true, {
      actions: [{ kind: 'trust', label: 'Trust', value: 'h' }],
    });
    const old = e('approval', 'Set up?', true, {
      actions: [{ kind: 'setup', label: 'Set up', value: '/p' }],
    });
    const entries = [old, answeredMark('2026-10-13T10:00:01Z', old), card, e('agent', 'later')];
    const { container } = render(
      <Thread
        title="t1"
        threadRef={ref}
        entries={entries}
        agentName="Claude"
        busy={false}
        post={vi.fn()}
      />,
    );
    const text = container.querySelector('.thread-entries')?.textContent ?? '';
    expect(text.indexOf('later')).toBeLessThan(text.indexOf('Trust it?'));
    // The answered card stays where it was; its mark is not shown, even with details.
    expect(text.indexOf('Set up?')).toBeLessThan(text.indexOf('later'));
    expect(screen.queryByRole('button', { name: /show details/i })).toBeNull();
    expect(text).not.toContain('#');
  });

  it("folds a card's long part until you open it", () => {
    const card = e('approval', 'Trust it?', true, {
      more: '.mcp.json\n- MCP server db: `npx db`',
      actions: [{ kind: 'trust', label: 'Trust', value: 'h' }],
    });
    render(
      <Thread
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
      <Thread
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
