import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PROJECT_THREAD, type ProjectState } from '@/shared';
import { TokenTable } from '@/webview/TokenTable';

afterEach(cleanup);

const row = (ticket: string, cacheRead: number) => ({
  ticket,
  runs: 1,
  durationMs: 1,
  tokensIn: 100,
  tokensOut: 2000,
  tokensCacheRead: cacheRead,
  tokensCacheWrite: 10,
});
const project: ProjectState = {
  path: '/repos/shop',
  name: 'shop',
  tickets: [],
  tokens: [row('a', 1_000_000), row('b', 1_500_000)],
  chatTokens: { project: { in: 5, out: 6, cacheRead: 7, cacheWrite: 8, costUsd: 1.5 } },
  epics: [],
  error: null,
};
const fold = { open: true, onToggle: () => undefined };

describe('TokenTable', () => {
  it('main chat: one row, the whole project, all tickets', () => {
    const ref = { project: project.path, thread: PROJECT_THREAD };
    render(<TokenTable project={project} threadRef={ref} ticketId={null} {...fold} />);
    expect(screen.getByText('This project, all tickets')).toBeTruthy();
    expect(screen.getByText('2.5M')).toBeTruthy();
    expect(screen.queryByText('this chat')).toBeNull();
    expect(screen.queryByText('Background runs')).toBeNull();
    expect(screen.queryByText(/Chat cost/)).toBeNull();
  });

  it("ticket chat: that ticket's runs and this chat, as before", () => {
    const ref = { project: project.path, thread: 'a' };
    render(<TokenTable project={project} threadRef={ref} ticketId="a" {...fold} />);
    expect(screen.getByText('Background runs')).toBeTruthy();
    expect(screen.getByText('this chat')).toBeTruthy();
    expect(screen.getByText('1.0M')).toBeTruthy();
  });
});
