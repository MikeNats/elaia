import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore, type Store } from '@/server/store/saved';
import { ALL_CHATS, chatKey, type ChatLine } from '@/shared';

let root: string;
let store: Store;
const ref = { project: '/repos/frontline', thread: '2026-10-13-add-csv' };

function entry(text: string, shown = true): ChatLine {
  return { at: '2026-10-13T00:00:00Z', kind: 'agent', text, shown, source: 'chat' };
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'elaia-store-'));
  store = createStore(root);
});

describe('projects', () => {
  it('adds a project once, keeps it across restarts, and removes it', () => {
    store.projects.add('/repos/frontline');
    store.projects.add('/repos/frontline');
    expect(createStore(root).projects.list()).toEqual([
      { path: '/repos/frontline', name: 'frontline', tool: null, docsDir: null },
    ]);
    store.projects.remove('/repos/frontline');
    expect(store.projects.list()).toEqual([]);
  });
});

describe('threads', () => {
  it('appends and reads entries per thread', () => {
    store.threads.append(ref, [entry('one'), entry('two', false)]);
    store.threads.append({ ...ref, thread: 'project' }, [entry('other')]);
    expect(store.threads.read(ref).map((e) => e.text)).toEqual(['one', 'two']);
  });

  it('skips a broken line instead of losing the whole thread', () => {
    store.threads.append(ref, [entry('kept')]);
    const file = store.threads.file(ref);
    writeFileSync(file, `${readFileSync(file, 'utf8')}{not json\n`);
    expect(store.threads.read(ref).map((e) => e.text)).toEqual(['kept']);
  });
});

describe('sessions', () => {
  it('keeps one session per folder, because a session cannot move folders', () => {
    expect(store.sessions.get(ref, '/repos/frontline')).toBeNull();
    store.sessions.set(ref, '/repos/frontline', 's1');
    store.sessions.set(ref, '/repos/frontline/.worktrees/x', 's2');
    expect(store.sessions.get(ref, '/repos/frontline')).toBe('s1');
    expect(store.sessions.get(ref, '/repos/frontline/.worktrees/x')).toBe('s2');
  });

  it('reads an old file that also lists allowed tools', () => {
    const old = { [chatKey(ref)]: { byFolder: { '/repo': 's1' }, allowed: ['Write'] } };
    writeFileSync(path.join(root, 'sessions.json'), JSON.stringify(old));
    expect(store.sessions.get(ref, '/repo')).toBe('s1');
  });
});

describe('runs', () => {
  it('marks a run once, and an old log copy counts as a mark', () => {
    expect(store.runs.mark(ref, 'coder-1700000000000')).toBe(true);
    expect(store.runs.mark(ref, 'coder-1700000000000')).toBe(false);
    writeFileSync(path.join(store.runs.dir(ref), 'qa-1.log'), 'an old copy\n');
    expect(store.runs.mark(ref, 'qa-1')).toBe(false);
  });
});

describe('session totals', () => {
  const totals = (n: number, costUsd: number) => ({
    in: n,
    out: n,
    cacheRead: n,
    cacheWrite: n,
    costUsd,
  });

  it('the first report is all new; the next one only what grew', () => {
    expect(store.sessionTotals.newPart('one', totals(10, 1.8))).toEqual(totals(10, 1.8));
    const part = store.sessionTotals.newPart('one', totals(25, 6.11));
    expect(part.in).toBe(15);
    expect(part.cacheWrite).toBe(15);
    expect(part.costUsd).toBeCloseTo(4.31, 10);
  });

  it('remembers after a restart, as a resumed claude goes on from its old totals', () => {
    store.sessionTotals.newPart('one', totals(10, 1.8));
    const part = createStore(store.root).sessionTotals.newPart('one', totals(25, 6.11));
    expect(part.costUsd).toBeCloseTo(4.31, 10);
  });

  it('a lower number means claude started counting again: all of it is new', () => {
    store.sessionTotals.newPart('one', totals(25, 6.11));
    expect(store.sessionTotals.newPart('one', totals(3, 0.14))).toEqual(totals(3, 0.14));
    expect(store.sessionTotals.newPart('one', totals(5, 0.2)).in).toBe(2);
  });

  it('two sessions do not mix, and no session means nothing to compare', () => {
    store.sessionTotals.newPart('one', totals(25, 6.11));
    expect(store.sessionTotals.newPart('two', totals(1, 0.5))).toEqual(totals(1, 0.5));
    expect(store.sessionTotals.newPart(null, totals(1, 0.5))).toEqual(totals(1, 0.5));
  });
});

describe('tokens, published', () => {
  it('sums chat tokens', () => {
    const t = { in: 1, out: 2, cacheRead: 3, cacheWrite: 4, costUsd: 0.5 };
    store.tokens.add(ref, t);
    store.tokens.add(ref, t);
    expect(store.tokens.read(ref.project)[ref.thread]).toEqual({
      in: 2,
      out: 4,
      cacheRead: 6,
      cacheWrite: 8,
      costUsd: 1,
    });
  });

  it('clears one chat token total, and keeps the others', () => {
    const t = { in: 1, out: 2, cacheRead: 3, cacheWrite: 4, costUsd: 0.5 };
    const other = { ...ref, thread: 'other' };
    store.tokens.add(ref, t);
    store.tokens.add(other, t);
    store.tokens.clear(ref);
    expect(store.tokens.read(ref.project)[ref.thread]).toBeUndefined();
    expect(store.tokens.read(ref.project)[other.thread]).toEqual(t);
  });

  it('keeps an all-time total of every chat in the project, which Clear never resets', () => {
    const t = { in: 1, out: 2, cacheRead: 3, cacheWrite: 4, costUsd: 0.5 };
    store.tokens.add(ref, t);
    store.tokens.add({ ...ref, thread: 'other' }, t);
    store.tokens.clear(ref);
    expect(store.tokens.read(ref.project)[ALL_CHATS]).toEqual({
      in: 2,
      out: 4,
      cacheRead: 6,
      cacheWrite: 8,
      costUsd: 1,
    });
  });

  it('the first time, the project total starts from what the chats hold now', () => {
    const t = { in: 1, out: 2, cacheRead: 3, cacheWrite: 4, costUsd: 0.5 };
    store.tokens.add(ref, t);
    // A token file from before the project total: no "*" key yet.
    const file = readdirSync(path.join(store.root, 'tokens')).map((f) =>
      path.join(store.root, 'tokens', f),
    )[0]!;
    const old = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    delete old[ALL_CHATS];
    writeFileSync(file, JSON.stringify(old));
    store.tokens.add({ ...ref, thread: 'other' }, t);
    expect(store.tokens.read(ref.project)[ALL_CHATS]?.in).toBe(2);
  });

  it("keeps each project's slash commands, across restarts", () => {
    expect(store.commands.read(ref.project)).toBeNull();
    store.commands.write(ref.project, ['/review', '/tool:push']);
    expect(createStore(store.root).commands.read(ref.project)).toEqual(['/review', '/tool:push']);
  });

  it('keeps the effort picked per chat, across restarts', () => {
    expect(store.efforts.get(ref)).toBeNull();
    store.efforts.set(ref, 'high');
    expect(createStore(root).efforts.get(ref)).toBe('high');
    expect(createStore(root).efforts.get({ ...ref, thread: 'project' })).toBeNull();
    expect(Object.values(store.efforts.all())).toEqual(['high']);
  });

  it('keeps the commit choice per chat, across restarts', () => {
    expect(store.commits.get(ref)).toBeNull();
    store.commits.set(ref, 'no-commit');
    expect(createStore(root).commits.get(ref)).toBe('no-commit');
    expect(createStore(root).commits.get({ ...ref, thread: 'project' })).toBeNull();
    expect(existsSync(path.join(root, 'commits.json'))).toBe(true);
    store.commits.set(ref, 'commit');
    expect(store.commits.all()).toEqual({ [`${ref.project}::${ref.thread}`]: 'commit' });
  });

  it('marks a published thread', () => {
    expect(store.published.has(ref)).toBe(false);
    store.published.mark(ref);
    expect(store.published.has(ref)).toBe(true);
  });

  it('falls back to empty when a file is corrupt', () => {
    mkdirSync(root, { recursive: true });
    writeFileSync(path.join(root, 'projects.json'), '{broken');
    expect(createStore(root).projects.list()).toEqual([]);
  });
});

describe('uploads', () => {
  const data = Buffer.from('fake png bytes').toString('base64');
  const png = (name: string) => ({ name, mediaType: 'image/png' as const, data });

  it("saves photos in the chat's own folder, never under the name they came with", () => {
    const saved = store.uploads.save(ref, [
      png('../../evil.png'),
      { name: 'b.jpg', mediaType: 'image/jpeg', data },
    ]);
    expect(saved.map((p) => p.mediaType)).toEqual(['image/png', 'image/jpeg']);
    for (const p of saved) {
      expect(p.file.startsWith('uploads/')).toBe(true);
      expect(p.file).not.toContain('evil');
      expect(p.file).not.toContain('..');
      expect(store.uploads.abs(p.file).startsWith(path.join(root, 'uploads') + path.sep)).toBe(
        true,
      );
    }
    expect(saved[0]?.file).toMatch(/\.png$/);
    expect(saved[1]?.file).toMatch(/\.jpg$/);
    expect(path.posix.dirname(saved[0]!.file)).toBe(path.posix.dirname(saved[1]!.file));
    expect(store.uploads.base64(saved[0]!.file)).toBe(data);
    const other = store.uploads.save({ ...ref, thread: 'project' }, [png('a.png')]);
    expect(path.posix.dirname(other[0]!.file)).not.toBe(path.posix.dirname(saved[0]!.file));
  });

  it('two sends at the same moment never overwrite each other', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    const one = store.uploads.save(ref, [png('a.png')]);
    const two = store.uploads.save(ref, [png('a.png')]);
    vi.restoreAllMocks();
    expect(one[0]?.file).not.toBe(two[0]?.file);
  });

  it('reads no file outside its uploads folder', () => {
    expect(() => store.uploads.abs('models.json')).toThrow();
    expect(() => store.uploads.abs('uploads/../models.json')).toThrow();
    expect(() => store.uploads.abs('/etc/passwd')).toThrow();
  });
});

describe('usage', () => {
  const row = (at: string, cost: number) => ({
    at,
    project: '/repos/frontline',
    thread: 'project',
    cost,
    tokens: 10,
    source: 'chat' as const,
  });
  const file = () => path.join(root, 'usage.jsonl');

  it('drops the rows before the cutoff and keeps the rest', () => {
    store.usage.add(row('2026-10-01T00:00:00Z', 5));
    store.usage.add(row('2026-10-12T00:00:00Z', 2));
    store.usage.drop('2026-10-06T10:00:00Z');
    expect(store.usage.since('')).toEqual([row('2026-10-12T00:00:00Z', 2)]);
    expect(readFileSync(file(), 'utf8').trim().split('\n')).toHaveLength(1);
  });

  it('leaves the file alone when no row is old, or when there is no file', () => {
    store.usage.drop('2026-10-06T10:00:00Z');
    expect(existsSync(file())).toBe(false);
    store.usage.add(row('2026-10-12T00:00:00Z', 2));
    const before = statSync(file()).ino;
    store.usage.drop('2026-10-06T10:00:00Z');
    expect(statSync(file()).ino).toBe(before);
  });
});
