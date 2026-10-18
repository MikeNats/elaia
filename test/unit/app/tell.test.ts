import { mkdirSync, mkdtempSync, readdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/app';
import { tell, tellDir } from '@/memory';
import { PROJECT_THREAD, threadKey } from '@/shared';
import { createStore } from '@/store';
import { FAKE_GLAFKA, fakeGlafkaDir } from '../../support/fakeGlafka';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { makeGlafkaTicket } from '../../support/ticket';
import { glafkaPlugin, withPlugin } from '../../support/plugins';

const ID = '2026-10-13-add-csv-export';
let project: string;
let leader: boolean;
let settings: Settings;

const app = () =>
  createApp({
    store: withPlugin(
      createStore(mkdtempSync(path.join(tmpdir(), 'elaia-tell-store-'))),
      glafkaPlugin(FAKE_GLAFKA),
    ),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    isLeader: () => leader,
    now: () => '2026-10-17T10:00:00Z',
  });

const texts = (a: App, thread: string) =>
  a.store.threads.read({ project, thread }).map((e) => `${e.kind}: ${e.text}`);
const env = (thread: string) => ({ ELAIA_PROJECT: project, ELAIA_THREAD: thread });
// What the `elaia` command does from a running turn of `from`, then the store watcher seeing it.
function send(a: App, from: string, words: string[], running = true) {
  const key = threadKey({ project, thread: from });
  if (running) a.store.locks.take(key);
  const said = tell(a.store, env(from), words, 1);
  const notes = readdirSync(tellDir(a.store.root)).map((n) => `tell/${n}`);
  a.storeChanged(notes);
  if (running) a.store.locks.release(key);
  return said;
}

beforeEach(async () => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-tell-project-')));
  mkdirSync(path.join(project, '.glafka'));
  leader = true;
  const fake = fakeGlafkaDir();
  fake.answer('poreia', { contract: 1, tickets: [makeGlafkaTicket()] });
  fake.answer('audit', { schema: 3, tickets: [], byRole: [] });
  fakeClaude('turn');
  settings = {
    plugins: [],
    platform: 'claude',
    agent: 'claude',
    claudePath: FAKE_CLAUDE,
    agentCommand: '',
    permissionMode: 'acceptEdits',
    allowedTools: [],
    autoAdvance: false,
  };
});

describe('elaia tell', { timeout: 20_000 }, () => {
  it('passes words from the main chat to the ticket named, and that chat answers', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'glafka');
    expect(send(a, PROJECT_THREAD, [ID, 'use', 'the', 'new', 'names'])).toBe(
      `Sent to ${ID}. Its own chat answers there.`,
    );
    await vi.waitFor(() =>
      expect(texts(a, ID)).toContain('you: From the main chat: use the new names'),
    );
    expect(readdirSync(tellDir(a.store.root))).toEqual([]);
  });

  it('refuses a ticket chat, and a target that is no open ticket or epic', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'glafka');
    expect(tell(a.store, env(ID), [ID, 'hi'], 1)).toMatch(/A ticket chat cannot/);
    send(a, PROJECT_THREAD, ['2026-01-01-gone', 'hi']);
    expect(texts(a, PROJECT_THREAD)).toContain(
      'error: There is no open ticket or epic "2026-01-01-gone".',
    );
  });

  it('runs only in the window that keeps the chats', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'glafka');
    leader = false;
    send(a, PROJECT_THREAD, [ID, 'hi']);
    expect(texts(a, ID).some((t) => t.includes('From the main chat'))).toBe(false);
    expect(readdirSync(tellDir(a.store.root))).toHaveLength(1);
  });

  it('does not pass on a note from a chat with no running turn: another chat cannot pass as it', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'glafka');
    send(a, PROJECT_THREAD, [ID, 'hi'], false);
    expect(texts(a, ID).some((t) => t.includes('From the main chat'))).toBe(false);
    expect(texts(a, PROJECT_THREAD)).toContain(
      `error: Not passed on to ${ID}: it came from no running turn of this chat.`,
    );
  });

  it('picks up a note a file event missed, on the next timer', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'glafka');
    const key = threadKey({ project, thread: PROJECT_THREAD });
    a.store.locks.take(key);
    tell(a.store, env(PROJECT_THREAD), [ID, 'late', 'news'], 1);
    await a.refreshAll();
    a.store.locks.release(key);
    await vi.waitFor(() => expect(texts(a, ID)).toContain('you: From the main chat: late news'));
  });
});
