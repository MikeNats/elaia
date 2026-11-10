import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
// First: the two files import each other, and this order gives chatTurn the mocked afterReply.
import '@/server/features/chats/chatTurn';
import { createApp, type App } from '@/server/app';
import type { Settings } from '@/server/store/inMemory';
import { afterReply } from '@/server/features/tickets/plan/planTicket';
import { createStore } from '@/server/store/saved';
import { chatKey, type ChatRef, type ToClient } from '@/shared';
import { FAKE_CLAUDE, fakeClaude } from '../../../../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../../../../support/fakePlugin';
import { makeTicket } from '../../../../../support/ticket';

// afterTurn runs for real unless a test makes one call fail.
vi.mock('@/server/features/tickets/plan/planTicket', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/server/features/tickets/plan/planTicket')>();
  return { ...real, afterReply: vi.fn(real.afterReply) };
});

const TICKET = '2026-10-13-add-csv-export';
let project: string;
let posted: ToClient[];
let settings: Settings;
let fake: ReturnType<typeof fakePlugin>;
let claude: ReturnType<typeof fakeClaude>;

function app() {
  const myPosts = posted;
  return createApp({
    store: withPlugin(
      createStore(mkdtempSync(path.join(tmpdir(), 'elaia-failed-store-'))),
      fake.plugin,
    ),
    settings: () => settings,
    post: (m) => myPosts.push(m),
    notify: () => undefined,
    now: () => '2026-10-13T10:00:00Z',
  });
}

const lastSnapshot = () => {
  const m = posted.filter((p) => p.type === 'snapshot').at(-1);
  return m?.type === 'snapshot' ? m.snapshot : null;
};
const entries = (a: App, ref: ChatRef) => a.store.threads.read(ref);
const texts = (a: App, ref: ChatRef, kind: string) =>
  entries(a, ref)
    .filter((e) => e.kind === kind)
    .map((e) => e.text);

// Sends "hello" and waits until its slow agent runs, so the next message has to wait.
async function startBusy(a: App, ref: ChatRef): Promise<{ done: Promise<void> }> {
  const done = a.send(ref, 'hello');
  await vi.waitFor(
    () => {
      expect(lastSnapshot()?.busy).toContain(chatKey(ref));
      expect(claude.calls().length).toBeGreaterThan(0);
    },
    { timeout: 3_000 },
  );
  return { done };
}

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-failed-project-')));
  posted = [];
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  // A run is on, so a message is a plain turn.
  fake.answer('tickets', [makeTicket({ stage: 'building' })]);
  claude = fakeClaude('turn');
  claude.slow(400);
  vi.mocked(afterReply).mockReset();
  settings = {
    plugins: [],
    claudePath: FAKE_CLAUDE,
    allowedTools: [],
  };
});

describe('the chat queue', { timeout: 15_000 }, () => {
  it('runs the next waiting message when afterTurn fails, and the queue ends empty', async () => {
    const a = app();
    await a.addProject(project);
    const ref = { project, thread: TICKET };
    vi.mocked(afterReply).mockRejectedValueOnce(new Error('boom: the run file is gone'));
    const { done } = await startBusy(a, ref);
    await a.send(ref, 'second');
    expect(lastSnapshot()?.queued?.[chatKey(ref)]).toBe(1);
    await done;
    expect(claude.calls()).toHaveLength(2);
    expect(texts(a, ref, 'error')).toContain('boom: the run file is gone');
    expect(lastSnapshot()?.queued).toEqual({});
  });
});

describe('when VS Code closes', { timeout: 15_000 }, () => {
  it('drops a waiting message with a Not sent line and starts no agent', async () => {
    const a = app();
    await a.addProject(project);
    const ref = { project, thread: TICKET };
    const { done } = await startBusy(a, ref);
    await a.send(ref, 'second');
    a.dispose();
    await done;
    expect(claude.calls()).toHaveLength(1);
    expect(afterReply).not.toHaveBeenCalled();
    expect(texts(a, ref, 'error')).toContain(
      'Not sent: Elaia closed before it ran. Send it again.',
    );
    expect(lastSnapshot()?.queued).toEqual({});
  });

  it('starts no agent for a message or a button after dispose', async () => {
    const a = app();
    await a.addProject(project);
    const ref = { project, thread: TICKET };
    a.dispose();
    await a.send(ref, 'too late');
    await a.push(ref);
    expect(claude.calls()).toHaveLength(0);
    expect(texts(a, ref, 'you')).toEqual([]);
  });
});

// What the workflow tool says when it cannot run.
const BROKEN = 'faketool could not run: the program is missing.';
// The error lines that say the tool could not run.
const notFound = (a: App, ref: ChatRef) => texts(a, ref, 'error').filter((t) => t.includes(BROKEN));

describe('errors show in the chat', { timeout: 15_000 }, () => {
  // The tool fails every command these buttons run.
  beforeEach(() => {
    for (const tool of ['close', 'cancel']) fake.fail(tool, BROKEN);
  });

  it('Close ticket says why it failed, every time you press it', async () => {
    const a = app();
    await a.addProject(project);
    const ref = { project, thread: TICKET };
    await a.closeTicket(ref);
    await a.closeTicket(ref);
    const failed = notFound(a, ref);
    expect(failed).toHaveLength(2);
    expect(failed[0]).toBe(`The ticket was not closed:\n${BROKEN}`);
  });

  it('Cancel ticket says why it failed, every time you press it', async () => {
    const a = app();
    await a.addProject(project);
    const ref = { project, thread: TICKET };
    await a.cancelTicket(ref);
    await a.cancelTicket(ref);
    const failed = notFound(a, ref);
    expect(failed).toHaveLength(2);
    expect(failed[0]).toBe(`The ticket was not cancelled:\n${BROKEN}`);
  });
});
