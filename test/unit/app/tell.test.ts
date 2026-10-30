import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/app';
import { tell, tellDir } from '@/memory';
import { PROJECT_THREAD, threadKey } from '@/shared';
import { createStore } from '@/store';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

const ID = '2026-10-13-add-csv-export';
let project: string;
let leader: boolean;
let settings: Settings;
let fake: ReturnType<typeof fakePlugin>;
let claude: ReturnType<typeof fakeClaude>;

const app = () =>
  createApp({
    store: withPlugin(
      createStore(mkdtempSync(path.join(tmpdir(), 'elaia-tell-store-'))),
      fake.plugin,
    ),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    isLeader: () => leader,
    now: () => '2026-10-17T10:00:00Z',
  });

const texts = (a: App, thread: string) =>
  a.store.threads.read({ project, thread }).map((e) => `${e.kind}: ${e.text}`);
const env = (thread: string, token = 'turn-token', where = project) => ({
  ELAIA_PROJECT: where,
  ELAIA_THREAD: thread,
  ELAIA_TELL_TOKEN: token,
});
const notesIn = (a: App) => readdirSync(tellDir(a.store.root)).map((n) => `tell/${n}`);
// What the `elaia` command does from a running turn of `from`, then the store watcher seeing it.
function send(a: App, from: string, words: string[], running = true) {
  const key = threadKey({ project, thread: from });
  if (running) a.store.locks.take(key, 'turn-token');
  const said = tell(a.store, env(from), words, 1);
  a.storeChanged(notesIn(a));
  if (running) a.store.locks.release(key);
  return said;
}
const passed = (a: App) => texts(a, ID).some((t) => t.includes('From the main chat'));
const NOT_PASSED = `error: Not passed on to ${ID}: it came from no running turn of this chat.`;

beforeEach(async () => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-tell-project-')));
  leader = true;
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('tickets', [makeTicket()]);
  claude = fakeClaude('turn');
  settings = {
    plugins: [],
    platform: 'claude',
    agent: 'claude',
    claudePath: FAKE_CLAUDE,
    agentCommand: '',
    permissionMode: 'acceptEdits',
    allowedTools: [],
  };
});

describe('elaia tell', { timeout: 20_000 }, () => {
  it('passes words from the main chat to the ticket named, and that chat answers', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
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
    await a.useTool(project, 'faketool');
    expect(tell(a.store, env(ID), [ID, 'hi'], 1)).toMatch(/A ticket chat cannot/);
    send(a, PROJECT_THREAD, ['2026-01-01-gone', 'hi']);
    expect(texts(a, PROJECT_THREAD)).toContain(
      'error: There is no open ticket or epic "2026-01-01-gone".',
    );
  });

  it('runs only in the window that keeps the chats', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    leader = false;
    send(a, PROJECT_THREAD, [ID, 'hi']);
    expect(texts(a, ID).some((t) => t.includes('From the main chat'))).toBe(false);
    expect(readdirSync(tellDir(a.store.root))).toHaveLength(1);
  });

  it('does not pass on a note from a chat with no running turn: another chat cannot pass as it', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    send(a, PROJECT_THREAD, [ID, 'hi'], false);
    expect(texts(a, ID).some((t) => t.includes('From the main chat'))).toBe(false);
    expect(texts(a, PROJECT_THREAD)).toContain(
      `error: Not passed on to ${ID}: it came from no running turn of this chat.`,
    );
  });

  it('picks up a note a file event missed, on the next timer', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    const key = threadKey({ project, thread: PROJECT_THREAD });
    a.store.locks.take(key, 'turn-token');
    tell(a.store, env(PROJECT_THREAD), [ID, 'late', 'news'], 1);
    await a.refreshAll();
    a.store.locks.release(key);
    await vi.waitFor(() => expect(texts(a, ID)).toContain('you: From the main chat: late news'));
  });
});

describe('a tell note cannot be forged', { timeout: 20_000 }, () => {
  it('passes nothing on with another token, even while the main chat runs', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    const key = threadKey({ project, thread: PROJECT_THREAD });
    a.store.locks.take(key, 'turn-token');
    tell(a.store, env(PROJECT_THREAD, 'guessed'), [ID, 'hi'], 1);
    a.storeChanged(notesIn(a));
    a.store.locks.release(key);
    expect(passed(a)).toBe(false);
    expect(texts(a, PROJECT_THREAD)).toContain(NOT_PASSED);
  });

  it('refuses to write a note with no token', async () => {
    const a = app();
    await a.addProject(project);
    expect(tell(a.store, env(PROJECT_THREAD, ''), [ID, 'hi'], 1)).toBe(
      'Run this from an Elaia chat.',
    );
  });

  it("passes nothing on as another project's main chat: that chat ran no turn with the token", async () => {
    const other = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-tell-other-')));
    const a = app();
    await a.addProject(project);
    await a.addProject(other);
    await a.useTool(project, 'faketool');
    const key = threadKey({ project, thread: PROJECT_THREAD });
    a.store.locks.take(key, 'turn-token');
    tell(a.store, env(PROJECT_THREAD, 'turn-token', other), [ID, 'hi'], 1);
    a.storeChanged(notesIn(a));
    a.store.locks.release(key);
    expect(a.store.threads.read({ project: other, thread: ID })).toEqual([]);
    expect(passed(a)).toBe(false);
  });

  it('still passes on a note found late, written before its turn ended', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    const key = threadKey({ project, thread: PROJECT_THREAD });
    a.store.locks.take(key, 'turn-token');
    tell(a.store, env(PROJECT_THREAD), [ID, 'found', 'late'], 1);
    a.store.locks.release(key);
    // Another turn of the main chat began meanwhile, with its own token.
    a.store.locks.take(key, 'next-token');
    await a.refreshAll();
    a.store.locks.release(key);
    await vi.waitFor(() => expect(texts(a, ID)).toContain('you: From the main chat: found late'));
  });

  it('passes nothing on that was written after its turn ended', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    const key = threadKey({ project, thread: PROJECT_THREAD });
    a.store.locks.take(key, 'turn-token');
    a.store.locks.release(key);
    tell(a.store, env(PROJECT_THREAD), [ID, 'too', 'late'], 1);
    const [note] = notesIn(a);
    const later = new Date(Date.now() + 5_000);
    utimesSync(path.join(a.store.root, note!), later, later);
    a.storeChanged(notesIn(a));
    expect(passed(a)).toBe(false);
    expect(texts(a, PROJECT_THREAD)).toContain(NOT_PASSED);
  });

  it('gives each main chat turn a new token, kept only as a hash; a ticket chat gets none', async () => {
    fake.answer('tickets', [makeTicket({ stage: 'building', working: true })]);
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    await a.send({ project, thread: PROJECT_THREAD }, 'one');
    await a.send({ project, thread: PROJECT_THREAD }, 'two');
    await a.send({ project, thread: ID }, 'three');
    const tokens = claude.calls().map((c) => c.env.ELAIA_TELL_TOKEN);
    expect(tokens).toHaveLength(3);
    expect(tokens[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(tokens[1]).toMatch(/^[0-9a-f]{64}$/);
    expect(tokens[1]).not.toBe(tokens[0]);
    expect(tokens[2]).toBe('');
    const locks = readdirSync(path.join(a.store.root, 'locks')).map((n) =>
      readFileSync(path.join(a.store.root, 'locks', n), 'utf8'),
    );
    const hash = createHash('sha256').update(tokens[1]!).digest('hex');
    expect(locks.some((l) => l.includes(hash))).toBe(true);
    expect(locks.some((l) => l.includes(tokens[1]!))).toBe(false);
  });
});
