import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createStore, projectKey, type Notebook } from '@/server/store/saved';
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
    const line = { at: '2026-10-29T10:00:00Z', kind: 'press' as const, step: 'build' as const };
    store.notebooks.write(ref, book({ history: [line] }));
    expect(store.notebooks.read(ref)).toEqual(book({ history: [line] }));
    expect(existsSync(fileOf(T))).toBe(true);
    expect(store.notebooks.read({ project, thread: 'other' })).toBeNull();
  });

  it('skips one bad line, and reads a broken file as none (H13)', () => {
    mkdirSync(path.dirname(fileOf(T)), { recursive: true });
    const good = { at: 'x', kind: 'card', name: 'done' };
    writeFileSync(fileOf(T), JSON.stringify({ ...book(), history: [good, { kind: 'what' }] }));
    expect(store.notebooks.read(ref)?.history).toEqual([good]);
    writeFileSync(fileOf(T), '{ not json');
    expect(store.notebooks.read(ref)).toBeNull();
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

  it('reads the ticket ids of the old one-file pictures, then drops those files', () => {
    const old = (dir: string, ids: string[]) => {
      const f = path.join(store.root, dir, `${projectKey(project)}.json`);
      mkdirSync(path.dirname(f), { recursive: true });
      writeFileSync(
        f,
        JSON.stringify(Object.fromEntries(ids.map((id) => [id, { position: 'x' }]))),
      );
      return f;
    };
    const tickets = old('tickets', ['t1', 't2']);
    const views = old('views', ['t2', 't3']);
    expect(store.notebooks.oldIds(project).sort()).toEqual(['t1', 't2', 't3']);
    store.notebooks.dropOld(project);
    expect(existsSync(tickets) || existsSync(views)).toBe(false);
    expect(store.notebooks.oldIds(project)).toEqual([]);
  });
});
