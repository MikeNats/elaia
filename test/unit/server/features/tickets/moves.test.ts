import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { FinishedRun, Ticket } from '@/shared';
import { noteEnded, track } from '@/server/features/tickets/running/followTickets';
import { makeTicket } from '../../../../support/ticket';

// Only what these lines touch: the run marks, the thread and the notebook, kept on real disk rules.
function fakeApp(runs: Record<string, FinishedRun[]> = {}, seen = new Set<string>()) {
  const lines: { at: string; text: string }[] = [];
  const books = new Map<string, unknown>();
  const store = {
    threads: { read: () => [] },
    published: { has: () => true, mark: () => undefined },
    notebooks: {
      read: (ref: { thread: string }) => books.get(ref.thread) ?? null,
      openTickets: () => [],
      write: (ref: { thread: string }, book: unknown) => books.set(ref.thread, book),
    },
    runs: {
      mark: (_: unknown, key: string) => {
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      },
    },
  };
  return { app: { store, runs, lines }, lines, seen };
}

vi.mock('@/server/features/setup/projectTool', () => ({
  workflowOf: (app: { runs: Record<string, FinishedRun[]> }) => ({
    finishedRuns: async () => app.runs,
  }),
}));
vi.mock('@/server/features/chats/output/chatLines', () => ({
  addLines: (app: { lines: unknown[] }, _: unknown, add: unknown[]) => app.lines.push(...add),
  note: (app: { lines: unknown[] }, _: unknown, __: string, text: string) =>
    app.lines.push({ text }),
}));
vi.mock('@/server/features/chats/output/saveToRepo', () => ({ keepNow: () => null }));
vi.mock('@/server/features/tickets/running/notebook', () => ({
  onTool: () => ({}),
  updateNotebook: (
    app: { store: { notebooks: { write: (r: unknown, b: unknown) => void } } },
    ref: unknown,
    change: (b: unknown) => unknown,
  ) => app.store.notebooks.write(ref, change({})),
}));
vi.mock('@/server/features/tickets/running/usageBar', () => ({ noteRun: () => undefined }));

const project = mkdtempSync(path.join(tmpdir(), 'elaia-moves-'));
const move = (key: string, at: string) => ({ key, at, text: `said ${key}` });
const look = async (made: ReturnType<typeof fakeApp>, ticket: Ticket) => {
  const app = made.app as never;
  (made.app as never as { deps: unknown }).deps = {
    store: made.app.store,
    now: () => '2026-11-02T23:59:00.000Z',
    post: () => undefined,
    notify: () => undefined,
  };
  await track(app, project, [ticket], new Map());
};
const said = (made: ReturnType<typeof fakeApp>) => made.lines.map((l) => l.text);

describe('every change of a ticket is told in its chat', () => {
  it('the first look keeps old changes quiet, and later ones are told', async () => {
    const made = fakeApp();
    await look(made, makeTicket({ moves: [move('old', '2026-11-02T10:00:00.000Z')] }));
    expect(said(made)).toEqual([]);
    await look(
      made,
      makeTicket({
        moves: [move('old', '2026-11-02T10:00:00.000Z'), move('new', '2026-11-02T11:00:00.000Z')],
      }),
    );
    expect(said(made)).toEqual(['said new']);
  });

  it('two changes between two looks are both told, in order, with their real times', async () => {
    const made = fakeApp();
    await look(made, makeTicket());
    await look(
      made,
      makeTicket({
        moves: [move('a', '2026-11-02T10:00:00.000Z'), move('b', '2026-11-02T10:00:05.000Z')],
      }),
    );
    expect(made.lines.map((l) => [l.text, l.at])).toEqual([
      ['said a', '2026-11-02T10:00:00.000Z'],
      ['said b', '2026-11-02T10:00:05.000Z'],
    ]);
  });

  it('never says a change twice, and a reload repeats nothing', async () => {
    const made = fakeApp();
    await look(made, makeTicket());
    const ticket = makeTicket({ moves: [move('a', '2026-11-02T10:00:00.000Z')] });
    await look(made, ticket);
    await look(made, ticket);
    const afterReload = fakeApp({}, made.seen);
    await look(afterReload, ticket);
    expect(said(made)).toEqual(['said a']);
    expect(said(afterReload)).toEqual([]);
  });

  it('a change made while Elaia was shut is told after the reload', async () => {
    const made = fakeApp();
    await look(made, makeTicket());
    const afterReload = fakeApp({}, made.seen);
    await look(afterReload, makeTicket({ moves: [move('late', '2026-11-02T10:00:00.000Z')] }));
    expect(said(afterReload)).toEqual(['said late']);
  });

  it('a run that ended sits in time order among the changes', async () => {
    const made = fakeApp();
    await look(made, makeTicket());
    made.app.runs = {
      [makeTicket().id]: [
        {
          role: 'build',
          key: 'coder-1',
          startedAt: '1',
          endedAt: '2026-11-02T10:30:00.000Z',
          log: '/x.log',
          exitCode: 0,
        },
      ],
    };
    await look(
      made,
      makeTicket({
        moves: [
          move('coder', '2026-11-02T10:00:00.000Z'),
          move('review', '2026-11-02T10:31:00.000Z'),
        ],
      }),
    );
    expect(said(made)).toEqual(['said coder', 'Build done: 0 commits.', 'said review']);
  });

  it('a review told nothing at its end still gets its result, on a later look', async () => {
    const made = fakeApp();
    await look(made, makeTicket());
    const reviewer = (key: string) => ({
      role: 'review',
      key,
      startedAt: '1',
      log: '/x.log',
      exitCode: 0,
    });
    made.app.runs = { [makeTicket().id]: [reviewer('reviewer-1'), reviewer('reviewer-2')] };
    await look(made, makeTicket());
    expect(said(made)).toEqual([]);
    await look(made, makeTicket({ moves: [move('result', '2026-11-02T10:00:00.000Z')] }));
    expect(said(made)).toEqual(['said result']);
  });

  it('a change that came with the close is told before the close', async () => {
    const made = fakeApp();
    await look(made, makeTicket());
    const now = makeTicket({
      stage: 'closed',
      moves: [move('pushed', '2026-11-02T10:00:00.000Z')],
    });
    noteEnded(made.app as never, project, makeTicket(), now);
    expect(said(made)).toEqual(['said pushed', 'Ticket closed']);
  });
});
