import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { chatKey, type ChatRef } from '@/shared';
import { createStore, forgetChat, projectKey } from '@/server/store/saved';
import { makeTicket } from '../../../../../support/ticket';

const project = '/repo/shop';
const T: ChatRef = { project, thread: '2026-10-13-add-csv-export' };
const OTHER: ChatRef = { project, thread: '2026-10-14-total-with-vat' };
const at = '2026-10-29T10:00:00Z';
const png = {
  name: 'a.png',
  mediaType: 'image/png' as const,
  data: Buffer.from('png').toString('base64'),
};
let root: string;
let store: ReturnType<typeof createStore>;

const lockFile = (key: string) =>
  path.join(root, 'locks', `${createHash('sha1').update(key).digest('hex')}.json`);
const leaveLock = (key: string, lock: object) => {
  mkdirSync(path.join(root, 'locks'), { recursive: true });
  writeFileSync(lockFile(key), JSON.stringify(lock));
};

// Everything Elaia keeps for one ticket chat on this machine.
function fill(ref: ChatRef): void {
  const log = path.join(mkdtempSync(path.join(tmpdir(), 'elaia-forget-run-')), 'log');
  writeFileSync(log, 'the coder said things\n');
  const ticket = makeTicket({ id: ref.thread, stage: 'pushed' });
  store.notebooks.write(ref, { stage: 'pushed', ticket, history: [] });
  store.threads.append(ref, [{ at, kind: 'you', text: 'hi', shown: true, source: 'chat' }]);
  store.runs.appendChat(ref, ['{"type":"system"}']);
  store.runs.copy(ref, 'coder-1', log);
  store.uploads.save(ref, [png]);
  store.sessions.set(ref, project, 'session-1');
  store.models.set(ref, 'opus');
  store.efforts.set(ref, 'high');
  store.commits.set(ref, 'no-commit');
  store.seen.mark([ref], at);
  store.inspect.update(ref, () => ({ on: true }));
  store.inspect.setPause(ref, true);
  store.tokens.add(ref, { in: 1, out: 1, cacheRead: 0, cacheWrite: 0, costUsd: 0.01 });
  store.usage.add({ at, project, thread: ref.thread, cost: 0.01, tokens: 2, source: 'chat' });
}

// What is still there for the chat, by name.
const left = (ref: ChatRef) => ({
  notebook: store.notebooks.read(ref) !== null,
  chat: existsSync(store.threads.file(ref)),
  runs: existsSync(store.runs.dir(ref)),
  photos: existsSync(path.join(root, 'uploads', projectKey(project), ref.thread)),
  session: store.sessions.get(ref, project) !== null,
  model: store.models.get(ref) !== null,
  effort: store.efforts.get(ref) !== null,
  commit: store.commits.get(ref) !== null,
  seen: store.seen.get(ref) !== null,
  inspect: existsSync(path.join(root, 'inspect', projectKey(project), `${ref.thread}.json`)),
  pause: store.inspect.paused(ref),
});
const KEYS = [
  'notebook',
  'chat',
  'runs',
  'photos',
  'session',
  'model',
  'effort',
  'commit',
  'seen',
  'inspect',
  'pause',
];
const ALL = Object.fromEntries(KEYS.map((k) => [k, true]));
const NONE = Object.fromEntries(KEYS.map((k) => [k, false]));

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'elaia-forget-'));
  store = createStore(root);
});

describe('forgetChat', () => {
  it('removes everything Elaia kept for that chat on this machine, its notebook too', () => {
    fill(T);
    expect(left(T)).toEqual(ALL);
    forgetChat(store, T);
    expect(left(T)).toEqual(NONE);
  });

  it('removes the live files', () => {
    fill(T);
    store.live.write(T, 'x');
    store.live.writeInspect(T, 'y');
    forgetChat(store, T);
    expect(existsSync(store.live.file(T))).toBe(false);
    expect(existsSync(store.live.inspectFile(T))).toBe(false);
  });

  it('leaves every other chat as it was', () => {
    fill(T);
    fill(OTHER);
    forgetChat(store, T);
    expect(left(OTHER)).toEqual(ALL);
    expect(store.notebooks.openTickets(project).map((t) => t.id)).toEqual([OTHER.thread]);
  });

  it('keeps the cost record and the published mark', () => {
    fill(T);
    store.published.mark(T);
    forgetChat(store, T);
    expect(store.tokens.read(project)[T.thread]?.costUsd).toBe(0.01);
    expect(store.usage.since('').map((r) => r.thread)).toEqual([T.thread]);
    expect(store.published.has(T)).toBe(true);
  });

  it('writes no file that does not hold the chat, and a broken one stays as it was', () => {
    fill(OTHER);
    writeFileSync(path.join(root, 'efforts.json'), '{ broken');
    const models = readFileSync(path.join(root, 'models.json'), 'utf8');
    forgetChat(store, T);
    expect(readFileSync(path.join(root, 'models.json'), 'utf8')).toBe(models);
    expect(readFileSync(path.join(root, 'efforts.json'), 'utf8')).toBe('{ broken');
  });

  it("a crash's old lock goes; a live window's lock stays", () => {
    leaveLock(chatKey(T), { pid: process.ppid, at: Date.now() - 200_000 });
    forgetChat(store, T);
    expect(existsSync(lockFile(chatKey(T)))).toBe(false);
    leaveLock(chatKey(T), { pid: process.ppid, at: Date.now() });
    forgetChat(store, T);
    expect(existsSync(lockFile(chatKey(T)))).toBe(true);
  });
});

describe('locks.elsewhere', () => {
  it('only a fresh lock of another live window counts', () => {
    const key = chatKey(T);
    expect(store.locks.elsewhere(key)).toBe(false);
    store.locks.take(key);
    expect(store.locks.elsewhere(key)).toBe(false);
    store.locks.release(key);
    // process.ppid: a pid that runs, but is not this window (the process that started the tests).
    leaveLock(key, { pid: process.ppid, at: Date.now() });
    expect(store.locks.elsewhere(key)).toBe(true);
    leaveLock(key, { pid: process.ppid, at: Date.now() - 200_000 });
    expect(store.locks.elsewhere(key)).toBe(false);
    leaveLock(key, { pid: process.ppid, at: Date.now(), endedAt: Date.now() });
    expect(store.locks.elsewhere(key)).toBe(false);
  });
});
