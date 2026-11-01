import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/server/app';
import { MAIN_CHAT, chatKey, type ToWebview } from '@/shared';
import { createStore } from '@/server/store/saved';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

let project: string;
let settings: Settings;
let claude: ReturnType<typeof fakeClaude>;
let fake: ReturnType<typeof fakePlugin>;
let posted: ToWebview[];

const app = () =>
  createApp({
    store: withPlugin(
      createStore(mkdtempSync(path.join(tmpdir(), 'elaia-busy-store-'))),
      fake.plugin,
    ),
    settings: () => settings,
    post: (m) => posted.push(m),
    notify: () => undefined,
    isLeader: () => true,
    now: () => '2026-10-17T10:00:00Z',
  });
const main = () => ({ project, thread: MAIN_CHAT });
const lines = (a: App, kind: string) =>
  a.store.threads
    .read(main())
    .filter((e) => e.kind === kind)
    .map((e) => e.text);

const busyNow = () => {
  const snap = posted.filter((m) => m.type === 'snapshot').at(-1);
  return snap?.type === 'snapshot' ? snap.snapshot.busy : [];
};

beforeEach(() => {
  posted = [];
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-busy-project-')));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('tickets', [makeTicket()]);
  claude = fakeClaude('turn');
  claude.slow(300);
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

describe('a message sent while a turn is still starting', { timeout: 20_000 }, () => {
  it('waits its turn and runs after the first one, in order, with no error', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    const one = a.send(main(), 'one');
    await new Promise((r) => setTimeout(r, 40));
    const two = a.send(main(), 'two');
    await Promise.all([one, two]);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(2));
    expect(lines(a, 'you').slice(-2)).toEqual(['one', 'two']);
    expect(lines(a, 'error')).toEqual([]);
    expect(claude.calls().map((c) => (c.text ?? '').includes('two'))).toEqual([false, true]);
  });
});

describe('Stop while a turn is still starting', { timeout: 20_000 }, () => {
  it('the agent never starts, the chat stops showing busy, and the next message runs', async () => {
    fake.answer('tickets', [makeTicket()]);
    const ticket = { project, thread: '2026-10-13-add-csv-export' };
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    // Asking the tool for the chat's rules takes a while: the turn is starting.
    fake.slow('ticket-rules', 400);
    const one = a.send(ticket, 'one');
    await vi.waitFor(() => {
      a.snapshot();
      expect(busyNow()).toContain(chatKey(ticket));
    });
    a.stop(ticket);
    expect(busyNow()).not.toContain(chatKey(ticket));
    await one;
    expect(claude.calls()).toEqual([]);
    expect(a.store.threads.read(ticket).at(-1)?.text).toBe('Stopped.');
    await a.send(ticket, 'two');
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    expect(claude.calls()[0]?.text).toContain('two');
  });

  it('also while the agent is made ready: a ticket chat asking the tool for its rules', async () => {
    fake.answer('tickets', [makeTicket({ stage: 'building', working: true })]);
    const ticket = { project, thread: '2026-10-13-add-csv-export' };
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    fake.slow('ticket-rules', 400);
    const one = a.send(ticket, 'one');
    await vi.waitFor(() => expect(fake.calls().at(-1)?.tool).toBe('ticket-rules'));
    a.stop(ticket);
    await one;
    expect(claude.calls()).toEqual([]);
    expect(a.store.threads.read(ticket).at(-1)?.text).toBe('Stopped.');
  });

  it('a message sent after Stop waits for the stopped turn to end, then runs', async () => {
    fake.answer('tickets', [makeTicket()]);
    const ticket = { project, thread: '2026-10-13-add-csv-export' };
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    fake.slow('ticket-rules', 400);
    const one = a.send(ticket, 'one');
    await vi.waitFor(() => {
      a.snapshot();
      expect(busyNow()).toContain(chatKey(ticket));
    });
    a.stop(ticket);
    const two = a.send(ticket, 'two');
    await Promise.all([one, two]);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    expect(claude.calls()[0]?.text).toContain('two');
    expect(a.store.threads.read(ticket).filter((e) => e.kind === 'error')).toEqual([]);
  });
});
