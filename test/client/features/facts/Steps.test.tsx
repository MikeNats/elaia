import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ChatLine } from '@/shared';
import { Activity } from '@/client/features/facts/Activity';
import { Steps } from '@/client/features/facts/Steps';

afterEach(cleanup);

const STAGES = [
  { id: 'plan', label: 'Plan' },
  { id: 'build', label: 'Build' },
  { id: 'review', label: 'Review' },
  { id: 'qa', label: 'QA' },
];
const line = (text: string, over: Partial<ChatLine> = {}): ChatLine => ({
  at: '2026-10-20T10:05:00Z',
  kind: 'progress',
  text,
  shown: false,
  source: 'tool',
  ...over,
});

describe("Steps: the tool's own steps", () => {
  it('marks the steps before as done, this one as now, the rest as to come', () => {
    render(<Steps stages={STAGES} step="review" />);
    expect(screen.getByText('Plan').closest('li')?.className).toContain('done');
    expect(screen.getByText('Build').closest('li')?.className).toContain('done');
    expect(screen.getByText('Review').closest('li')?.className).toContain('now');
    expect(screen.getByText('QA').closest('li')?.className).toContain('next');
  });

  it('marks the step now with a filled blue dot; done ✓, to come ○', () => {
    render(<Steps stages={STAGES} step="review" />);
    const mark = (label: string) =>
      screen.getByText(label).closest('li')?.querySelector('.step-mark');
    expect(mark('Review')?.className).toContain('step-dot');
    expect(mark('Review')?.textContent).toBe('●');
    expect(mark('Plan')?.textContent).toBe('✓');
    expect(mark('Plan')?.className).not.toContain('step-dot');
    expect(mark('QA')?.textContent).toBe('○');
  });

  it('no steps from the tool: nothing', () => {
    const { container } = render(<Steps stages={[]} step={null} />);
    expect(container.textContent).toBe('');
  });
});

describe('Activity: what happened, from the status lines', () => {
  it('lists only the hidden status lines, oldest first', () => {
    const entries = [
      line('Coder started'),
      line('All tasks done.', { shown: true }),
      line('a tool call', { source: 'chat' }),
      line('Review: a.ts:3 — bug', { kind: 'finding' }),
    ];
    render(<Activity entries={entries} open onToggle={() => undefined} />);
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toHaveLength(2);
    expect(items[0]).toContain('Coder started');
    expect(items[1]).toContain('Review: a.ts:3 — bug');
  });

  it('lists a run report under its line, opened with one click', () => {
    const entries = [
      line('Build done: 2 commits.', { shown: true }),
      line('**Status:** done.', { kind: 'report' }),
    ];
    render(<Activity entries={entries} open onToggle={() => undefined} />);
    const summary = screen.getByText('Build done: 2 commits.');
    expect(summary.closest('details')).not.toBeNull();
    expect(screen.getByText('done.', { exact: false })).toBeTruthy();
  });

  it('nothing yet: says so', () => {
    render(<Activity entries={[]} open onToggle={() => undefined} />);
    expect(screen.getByText('Nothing yet.')).toBeTruthy();
  });

  // 2026-10-31: a coder made 6 commits and Activity stayed empty. It reads them from the ticket,
  // newest first; while the coder works, a live dot says so.
  it("lists the ticket's commits, newest first; a live line while the coder works", () => {
    const { rerender } = render(
      <Activity entries={[]} commits={['first', 'second']} open onToggle={() => undefined} />,
    );
    expect(screen.getByText('Commits')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toEqual(['second', 'first']);
    expect(screen.queryByText('Nothing yet.')).toBeNull();
    rerender(<Activity entries={[]} commits={['first']} working open onToggle={() => undefined} />);
    expect(screen.getByText('Coder working')).toBeTruthy();
  });
});
