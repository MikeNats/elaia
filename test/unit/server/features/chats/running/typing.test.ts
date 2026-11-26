import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noteAgent, clearAgents } from '@/server/features/chats/running/whileRunning';
import type { AppState } from '@/server/store/inMemory';
import type { ToClient } from '@/shared';

const ref = { project: '/p', thread: 't1' };

function fakeApp() {
  const posted: ToClient[] = [];
  const app = {
    deps: { now: () => 'NOW', post: (m: ToClient) => posted.push(m) },
    typing: { now: new Map(), changed: new Map(), timer: null },
    live: new Map(),
    liveTokens: new Map(),
    liveTimer: null,
    projects: new Map(),
  } as unknown as AppState;
  const typed = () => posted.filter((m) => m.type === 'typing');
  return { app, typed };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('the words being typed, sent to the page', () => {
  it('adds up the words, and sends them a few times a second, not each piece', () => {
    const { app, typed } = fakeApp();
    noteAgent(app, ref, { kind: 'words', text: 'Hello, ', turn: 'T1' });
    noteAgent(app, ref, { kind: 'words', text: 'friend', turn: 'T1' });
    expect(typed()).toEqual([]);
    vi.advanceTimersByTime(100);
    expect(typed()).toEqual([
      { type: 'typing', ref, typing: { turn: 'T1', at: 'NOW', text: 'Hello, friend' } },
    ]);
  });

  it('the whole text line ends them', () => {
    const { app, typed } = fakeApp();
    noteAgent(app, ref, { kind: 'words', text: 'Hi', turn: 'T1' });
    vi.advanceTimersByTime(100);
    noteAgent(app, ref, { kind: 'text', text: 'Hi there.' });
    vi.advanceTimersByTime(100);
    expect(typed().at(-1)).toEqual({ type: 'typing', ref, typing: null });
  });

  it('the next piece starts fresh, and a stopped turn leaves no words behind', () => {
    const { app, typed } = fakeApp();
    noteAgent(app, ref, { kind: 'words', text: 'One', turn: 'T1' });
    noteAgent(app, ref, { kind: 'text', text: 'One.' });
    noteAgent(app, ref, { kind: 'words', text: 'Two', turn: 'T1' });
    vi.advanceTimersByTime(100);
    expect(typed().at(-1)).toMatchObject({ typing: { text: 'Two' } });
    clearAgents(app, ref);
    vi.advanceTimersByTime(100);
    expect(typed().at(-1)).toEqual({ type: 'typing', ref, typing: null });
  });
});
