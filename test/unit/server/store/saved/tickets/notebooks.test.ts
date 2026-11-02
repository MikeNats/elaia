import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createStore } from '@/server/store/saved';
import { projectKey } from '@/server/store/saved/files';
import type { Notebook } from '@/server/store/saved/tickets';
import { makeTicket } from '../../../../../support/ticket';

let store: ReturnType<typeof createStore>;
const project = '/repo/shop';
const T = makeTicket().id;
const ref = { project, thread: T };
const book = (over: Partial<Notebook> = {}): Notebook => ({
  stage: 'planned',
  ticket: makeTicket(),
  history: [],
  ...over,
});
const fileOf = (id: string) =>
  path.join(store.root, 'notebooks', projectKey(project), `${id}.json`);

beforeEach(() => {
  store = createStore(mkdtempSync(path.join(tmpdir(), 'elaia-notebooks-')));
});

describe('one notebook per ticket', () => {
  it('keeps the whole notebook in one file per ticket', () => {
    const line = { at: '2026-10-29T10:00:00Z', kind: 'tell' as const, reason: 'checks failed' };
    store.notebooks.write(ref, book({ history: [line] }));
    expect(store.notebooks.read(ref)).toEqual(book({ history: [line] }));
    expect(existsSync(fileOf(T))).toBe(true);
    expect(store.notebooks.read({ project, thread: 'other' })).toBeNull();
  });

  it('skips one bad line, and reads a broken file as none (H13)', () => {
    mkdirSync(path.dirname(fileOf(T)), { recursive: true });
    const good = { at: 'x', kind: 'tell', reason: 'checks failed' };
    writeFileSync(fileOf(T), JSON.stringify({ ...book(), history: [good, { kind: 'what' }] }));
    expect(store.notebooks.read(ref)?.history).toEqual([good]);
    writeFileSync(fileOf(T), '{ not json');
    expect(store.notebooks.read(ref)).toBeNull();
  });

  it('an old notebook still loads: old keys go, lines Elaia no longer writes are skipped', () => {
    mkdirSync(path.dirname(fileOf(T)), { recursive: true });
    const at = '2026-10-29T10:00:00Z';
    const tool = { at, kind: 'tool', stage: 'planned', prUrl: null, waits: null };
    const old = [
      { ...tool, asks: 'rounds' },
      { at, kind: 'press', step: 'answer' },
      { at, kind: 'rules', rules: [{ id: 'r1', text: 'x', from: 'you' }] },
      { at, kind: 'answers', said: 'k' },
      { at, kind: 'press', step: 'build' },
      { at, kind: 'card', name: 'done' },
      { at, kind: 'tell', reason: 'checks failed' },
    ];
    const ticket = { ...makeTicket(), asks: { id: 'q', text: 'x', choices: [] } };
    writeFileSync(fileOf(T), JSON.stringify({ ...book(), ticket, history: old }));
    const read = store.notebooks.read(ref);
    expect(read?.ticket).toEqual(makeTicket());
    expect(read?.history).toEqual([tool, { at, kind: 'tell', reason: 'checks failed' }]);
  });

  it('lists only open tickets: an ended one stays on disk, not in the list (H10)', () => {
    store.notebooks.write(ref, book());
    const gone = makeTicket({ id: '2026-10-12-gone', stage: 'closed' });
    store.notebooks.write(
      { project, thread: gone.id },
      { stage: 'closed', ticket: gone, history: [] },
    );
    expect(store.notebooks.openTickets(project).map((t) => t.id)).toEqual([T]);
    expect(existsSync(fileOf(gone.id))).toBe(true);
    expect(store.notebooks.openTickets('/repo/none')).toEqual([]);
  });
});
