import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Thread } from '@/webview/Thread';

afterEach(cleanup);

const ref = { project: '/repos/shop', thread: '2026-10-13-add-csv-export' };

describe('the next-step bar in a ticket chat', () => {
  it('shows what the ticket waits for, with its buttons, below the messages', () => {
    const post = vi.fn();
    render(
      <Thread
        title="shop › csv"
        threadRef={ref}
        entries={[]}
        agentName="Claude"
        busy={false}
        next={{
          text: 'Waits for you: QA could not check AC-4',
          actions: [
            {
              kind: 'terminal',
              label: 'Skip AC-4 (QA could not check it)',
              value: 'tool skip AC-4',
              thread: ref.thread,
            },
            { kind: 'advance', label: 'Next step', value: ref.thread },
          ],
        }}
        post={post}
      />,
    );
    expect(screen.getByRole('status').textContent).toContain(
      'Waits for you: QA could not check AC-4',
    );
    fireEvent.click(screen.getByText('Skip AC-4 (QA could not check it)'));
    expect(post).toHaveBeenCalledWith({
      type: 'terminal',
      project: ref.project,
      ticket: ref.thread,
      command: 'tool skip AC-4',
    });
    fireEvent.click(screen.getByText('Next step'));
    expect(post).toHaveBeenCalledWith({
      type: 'advance',
      project: ref.project,
      ticket: ref.thread,
    });
  });

  it('shows no bar in a chat without a next step', () => {
    render(
      <Thread
        title="shop"
        threadRef={ref}
        entries={[]}
        agentName="Claude"
        busy={false}
        post={vi.fn()}
      />,
    );
    expect(screen.queryByRole('status')).toBeNull();
  });
});
