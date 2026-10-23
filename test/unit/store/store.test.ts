import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore, type Store } from '@/store';
import { ALL_CHATS, type ThreadEntry } from '@/shared';
import { makeTicket } from '../../support/ticket';

let root: string;
let store: Store;
const ref = { project: '/repos/frontline', thread: '2026-10-13-add-csv' };

function entry(text: string, shown = true): ThreadEntry {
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
      { path: '/repos/frontline', name: 'frontline', tool: null, docsDir: null, ask: true },
    ]);
    store.projects.remove('/repos/frontline');
    expect(store.projects.list()).toEqual([]);
  });
});

describe('threads', () => {
  it('finds the thread of a changed store file, only for projects it is given', () => {
    const file = path.relative(root, store.threads.file(ref));
    expect(store.threads.refOf(file, ['/repos/other', ref.project])).toEqual(ref);
    expect(store.threads.refOf(file, ['/repos/other'])).toBeNull();
    expect(store.threads.refOf(`${file}.tmp`, [ref.project])).toBeNull();
    expect(store.threads.refOf('runs/x.log', [ref.project])).toBeNull();
    expect(store.threads.refOf('seen.json', [ref.project])).toBeNull();
  });

  it('appends and reads entries per thread', () => {
    store.threads.append(ref, [entry('one'), entry('two', false)]);
    store.threads.append({ ...ref, thread: 'project' }, [entry('other')]);
    expect(store.threads.read(ref).map((e) => e.text)).toEqual(['one', 'two']);
  });

  it('tail returns the last shown entries only', () => {
    store.threads.append(ref, [entry('a'), entry('hidden', false), entry('b'), entry('c')]);
    expect(store.threads.tail(ref, 2).map((e) => e.text)).toEqual(['b', 'c']);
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

  it('remembers allowed tools per thread, once each', () => {
    store.sessions.allow(ref, 'Write');
    store.sessions.allow(ref, 'Write');
    expect(store.sessions.allowed(ref)).toEqual(['Write']);
  });
});

describe('runs', () => {
  it('copies a finished run log once', () => {
    const src = path.join(root, 'log');
    writeFileSync(src, 'line\n');
    expect(store.runs.copy(ref, 'coder-1700000000000', src)).toBe(true);
    expect(store.runs.copy(ref, 'coder-1700000000000', src)).toBe(false);
    const copied = path.join(store.runs.dir(ref), 'coder-1700000000000.log');
    expect(readFileSync(copied, 'utf8')).toBe('line\n');
  });

  it('copies no symlink and no folder: a short note takes the place of each log', () => {
    const secret = path.join(root, 'secret');
    writeFileSync(secret, 'my secret\n');
    const link = path.join(root, 'link.log');
    symlinkSync(secret, link);
    expect(store.runs.copy(ref, 'qa-1', link)).toBe(true);
    expect(store.runs.copy(ref, 'qa-2', root)).toBe(true);
    const read = (key: string) =>
      readFileSync(path.join(store.runs.dir(ref), `${key}.log`), 'utf8');
    expect(read('qa-1')).toBe(`Elaia did not copy ${link}: it is not a plain file.\n`);
    expect(read('qa-2')).toBe(`Elaia did not copy ${root}: it is not a plain file.\n`);
    expect(store.runs.copy(ref, 'qa-1', link)).toBe(false);
  });
});

describe('views, tokens, published', () => {
  it('round-trips the last seen views and sums chat tokens', () => {
    store.views.write(ref.project, { a: makeTicket({ id: 'a' }) });
    expect(Object.keys(store.views.read(ref.project))).toEqual(['a']);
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

describe('locks', () => {
  const lockFile = (key: string) =>
    path.join(root, 'locks', `${createHash('sha1').update(key).digest('hex')}.json`);
  const leave = (key: string, lock: object) => {
    mkdirSync(path.join(root, 'locks'), { recursive: true });
    writeFileSync(lockFile(key), JSON.stringify(lock));
  };
  const readLock = (key: string) =>
    JSON.parse(readFileSync(lockFile(key), 'utf8')) as { pid: number; at: number };
  // A pid that runs, but is not this window: the process that started the tests.
  const other = process.ppid;

  afterEach(() => {
    vi.useRealTimers();
  });

  it('takes an old lock whose pid runs again: the pid was reused after a crash', () => {
    leave('k', { pid: other, at: Date.now() - 200_000 });
    expect(store.locks.take('k')).toBe(true);
  });

  it('keeps out a fresh lock held by a live window', () => {
    leave('k', { pid: other, at: Date.now() });
    expect(store.locks.take('k')).toBe(false);
  });

  it('takes a lock with no time, as an older Elaia wrote it', () => {
    leave('k', { pid: other });
    expect(store.locks.take('k')).toBe(true);
  });

  it('keeps its lock fresh while the turn runs, and stops once it lets go', () => {
    vi.useFakeTimers();
    expect(store.locks.take('k')).toBe(true);
    vi.advanceTimersByTime(160_000);
    const lock = readLock('k');
    expect(lock.pid).toBe(process.pid);
    expect(Date.now() - lock.at).toBeLessThanOrEqual(30_000);
    store.locks.release('k');
    expect(existsSync(lockFile('k'))).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps an ended turn that could tell as ended: never running, free to take', () => {
    expect(store.locks.take('k', 'tok')).toBe(true);
    expect(store.locks.running('k')).toBe(true);
    store.locks.release('k');
    const lock = JSON.parse(readFileSync(lockFile('k'), 'utf8')) as Record<string, unknown>;
    expect(lock.endedAt).toEqual(expect.any(Number));
    expect(lock).not.toHaveProperty('token');
    expect(JSON.stringify(lock)).not.toContain('"tok"');
    expect(store.locks.running('k')).toBe(false);
    // Another window: an ended record is free, and not a running turn there either.
    leave('k', { ...lock, pid: other });
    expect(createStore(root).locks.running('k')).toBe(false);
    expect(createStore(root).locks.take('k')).toBe(true);
  });

  it('a turn with no tell token leaves no record when it ends', () => {
    store.locks.take('k');
    store.locks.release('k');
    expect(existsSync(lockFile('k'))).toBe(false);
  });

  it('knows a note by its token: from the running turn, or written before an ended one', () => {
    store.locks.take('k', 'tok');
    expect(store.locks.cameFromTurn('k', 'tok', Date.now())).toBe(true);
    expect(store.locks.cameFromTurn('k', 'other', Date.now())).toBe(false);
    const before = Date.now() - 1_000;
    store.locks.release('k');
    expect(store.locks.cameFromTurn('k', 'tok', before)).toBe(true);
    expect(store.locks.cameFromTurn('k', 'tok', Date.now() + 5_000)).toBe(false);
    expect(store.locks.cameFromTurn('k', '', before)).toBe(false);
  });

  it('forgets an ended turn after ten minutes, and drops its old record', () => {
    vi.useFakeTimers();
    store.locks.take('old', 'tok');
    const written = Date.now();
    store.locks.release('old');
    vi.advanceTimersByTime(11 * 60_000);
    expect(store.locks.cameFromTurn('old', 'tok', written)).toBe(false);
    store.locks.take('k');
    store.locks.release('k');
    expect(existsSync(lockFile('old'))).toBe(false);
  });

  it('never takes back a lock another window took meanwhile', () => {
    vi.useFakeTimers();
    store.locks.take('k');
    leave('k', { pid: other, at: Date.now() });
    vi.advanceTimersByTime(30_000);
    expect(readLock('k').pid).toBe(other);
    store.locks.release('k');
    expect(existsSync(lockFile('k'))).toBe(true);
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
