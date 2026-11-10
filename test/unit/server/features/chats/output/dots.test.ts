import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '@/server/app';
import type { Settings } from '@/server/store/inMemory';
import { createStore } from '@/server/store/saved';
import { chatKey, type ChatRef, type ToClient } from '@/shared';
import { FAKE_CLAUDE } from '../../../../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../../../../support/fakePlugin';
import { makeTicket } from '../../../../../support/ticket';

// The tree's dots and "seen" in the one window that runs Elaia.

const T = '2026-10-13-add-csv-export';
let project: string;
let root: string;
let fake: ReturnType<typeof fakePlugin>;
let settings: Settings;
let clock: string;

function start() {
  const posts: ToClient[] = [];
  const app = createApp({
    store: withPlugin(createStore(root), fake.plugin),
    settings: () => settings,
    post: (m) => posts.push(m),
    notify: () => undefined,
    now: () => clock,
  });
  return { app, posts };
}
type Running = ReturnType<typeof start>;

const ref = (): ChatRef => ({ project, thread: T });
const dot = ({ posts }: Running) => {
  const snap = posts.filter((m) => m.type === 'snapshot').at(-1);
  return snap?.type === 'snapshot' ? snap.snapshot.attention?.[chatKey(ref())] : undefined;
};
// T's coder ended: its short line in the chat is a shown line, so it makes the dot.
async function aLineComes({ app }: Running) {
  const log = path.join(project, 'coder.log');
  writeFileSync(log, '{"type":"result","result":"done"}\n');
  const run = {
    role: 'build',
    key: 'coder-1',
    startedAt: clock,
    log,
    exitCode: 0,
  };
  fake.answer('runs', { [T]: [run] });
  await app.refresh(project);
}

beforeEach(() => {
  clock = '2026-10-13T10:00:00Z';
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-dots-project-')));
  root = mkdtempSync(path.join(tmpdir(), 'elaia-dots-store-'));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('tickets', [makeTicket()]);
  settings = { plugins: [], claudePath: FAKE_CLAUDE, allowedTools: [] };
});

describe('the dots', { timeout: 30_000 }, () => {
  it('a new line reaches the screen and puts a dot on its thread', async () => {
    const elaia = start();
    await elaia.app.addProject(project);
    elaia.app.openThread(ref());
    await aLineComes(elaia);
    const live = elaia.posts.filter((m) => m.type === 'entries' && m.ref.thread === T);
    expect(live.length).toBeGreaterThan(0);
    expect(dot(elaia)).toBe('new');
  });

  it('no dot when you are at the bottom of that thread', async () => {
    const elaia = start();
    await elaia.app.addProject(project);
    elaia.app.openThread(ref());
    elaia.app.viewing(ref(), true);
    await aLineComes(elaia);
    elaia.app.snapshot();
    expect(dot(elaia)).toBeUndefined();
  });

  it('an old saved card makes no dot: it holds nothing', async () => {
    const elaia = start();
    await elaia.app.addProject(project);
    elaia.app.store.threads.append(ref(), [
      { at: clock, kind: 'approval', text: 'Old', shown: false, source: 'tool' },
    ]);
    const reloaded = start();
    reloaded.app.load();
    expect(dot(reloaded)).toBeUndefined();
  });

  it('reading the thread to its bottom takes the dot away', async () => {
    const elaia = start();
    await elaia.app.addProject(project);
    await aLineComes(elaia);
    expect(dot(elaia)).toBe('new');
    clock = '2026-10-13T10:05:00Z';
    elaia.app.viewing(ref(), true);
    expect(dot(elaia)).toBeUndefined();
  });

  it('what you read stays read after a reload, and a line you did not see still shows', async () => {
    const first = start();
    await first.app.addProject(project);
    first.app.viewing(ref(), true);
    first.app.viewing(null, false);
    clock = '2026-10-13T10:01:00Z';
    await aLineComes(first);
    await first.app.dispose();
    const unread = start();
    unread.app.load();
    expect(dot(unread)).toBe('new');
    clock = '2026-10-13T10:05:00Z';
    unread.app.viewing(ref(), true);
    await unread.app.dispose();
    const read = start();
    read.app.load();
    expect(dot(read)).toBeUndefined();
  });
});
