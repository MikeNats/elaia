import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App } from '@/server/app';
import type { Settings } from '@/server/store/inMemory';
import type { Ticket, ChatRef, ToClient } from '@/shared';
import { createStore } from '@/server/store/saved';
import { buttonLabels } from '../../support/buttons';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

const T = '2026-10-13-add-csv-export';
let project: string;
let worktree: string;
let store: ReturnType<typeof createStore>;
let settings: Settings;
let fake: ReturnType<typeof fakePlugin>;
let made: App[] = [];
let posted: ToClient[] = [];

const app = () => {
  const a = createApp({
    store: withPlugin(store, fake.plugin),
    settings: () => settings,
    post: (m) => void posted.push(m),
    notify: () => undefined,
    now: () => new Date().toISOString(),
  });
  made.push(a);
  return a;
};
const ref = (): ChatRef => ({ project, thread: T });
const started = (over: Partial<Ticket>) =>
  makeTicket({ id: T, started: true, stage: 'building', worktree, ...over });
const planned = () => makeTicket({ id: T, started: false, stage: 'planned' });
const errors = (a: App) =>
  a.store.threads
    .read(ref())
    .filter((e) => e.kind === 'error')
    .map((e) => e.text);
const ran = (tool: string) => fake.calls().some((c) => c.tool === tool);
async function ready(a: App) {
  await a.addProject(project);
}
const PR = 'https://github.com/x/shop/pull/47';
const closes = () => fake.calls().filter((c) => c.tool === 'close').length;

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-guard-project-')));
  worktree = path.join(project, '.worktrees', T);
  mkdirSync(worktree, { recursive: true });
  store = createStore(mkdtempSync(path.join(tmpdir(), 'elaia-guard-store-')));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  posted = [];
  fake.answer('tickets', [started({ stage: 'pushed' })]);
  settings = {
    plugins: [],
    claudePath: FAKE_CLAUDE,
    allowedTools: [],
  };
});
afterEach(() => {
  for (const a of made) a.dispose();
  made = [];
});

describe('Close and Cancel wait while an agent works in the ticket', { timeout: 20_000 }, () => {
  it('the chat answers here: refused in plain words, and the tool runs nothing', async () => {
    const claude = fakeClaude('turn');
    const a = app();
    await ready(a);
    const release = claude.hold();
    const talk = a.send(ref(), 'hello');
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    await a.closeTicket(ref());
    expect(errors(a).at(-1)).toBe(
      'The chat is still answering. Wait for it, or press Stop, then close the ticket.',
    );
    expect(ran('close')).toBe(false);
    release();
    await talk;
  });

  it.each(['close', 'cancel'] as const)(
    'a coder works in the ticket, outside the chat: %s is refused; it works once the coder ended',
    async (how) => {
      fakeClaude('turn');
      fake.answer('tickets', [started({ working: true, builder: 'running' })]);
      const a = app();
      await ready(a);
      const press = () => (how === 'close' ? a.closeTicket(ref()) : a.cancelTicket(ref()));
      await press();
      expect(errors(a).at(-1)).toBe(
        `The coder or its review is still working. Wait for it, then ${how} the ticket.`,
      );
      expect(ran(how)).toBe(false);
      fake.answer('tickets', [started({})]);
      await a.refresh(project);
      await press();
      expect(ran(how)).toBe(true);
    },
  );
});

describe('while Close or Cancel runs, no agent starts in the ticket', { timeout: 20_000 }, () => {
  it('a message typed meanwhile is refused in plain words; no turn starts, then or later', async () => {
    const claude = fakeClaude('turn');
    const a = app();
    await ready(a);
    fake.slow('close', 1000);
    const closing = a.closeTicket(ref());
    await vi.waitFor(() => expect(ran('close')).toBe(true));
    await a.send(ref(), 'how is it going?');
    expect(errors(a).at(-1)).toBe('This ticket is being closed. Wait for it to finish.');
    await closing;
    expect(claude.calls()).toHaveLength(0);
  });

  it('close typed again meanwhile: refused, and the tool closes once', async () => {
    fakeClaude('turn');
    const a = app();
    await ready(a);
    fake.slow('close', 1000);
    const closing = a.closeTicket(ref());
    await vi.waitFor(() => expect(ran('close')).toBe(true));
    await a.send(ref(), 'close');
    expect(errors(a).at(-1)).toBe('This ticket is being closed. Wait for it to finish.');
    await closing;
    expect(closes()).toBe(1);
  });

  it('Create the PR pressed during a Close: refused in plain words; no agent starts', async () => {
    const claude = fakeClaude('turn');
    const a = app();
    await ready(a);
    fake.slow('close', 1000);
    const closing = a.closeTicket(ref());
    await vi.waitFor(() => expect(ran('close')).toBe(true));
    await a.push(ref());
    expect(errors(a).at(-1)).toBe('This ticket is being closed. Wait for it to finish.');
    await closing;
    expect(claude.calls()).toHaveLength(0);
  });

  it('Cancel: a message meanwhile is refused the same way', async () => {
    const claude = fakeClaude('turn');
    const a = app();
    await ready(a);
    fake.slow('cancel', 1000);
    const cancelling = a.cancelTicket(ref());
    await vi.waitFor(() => expect(ran('cancel')).toBe(true));
    await a.send(ref(), 'hello');
    expect(errors(a).at(-1)).toBe('This ticket is being cancelled. Wait for it to finish.');
    await cancelling;
    expect(claude.calls()).toHaveLength(0);
  });

  it('a Build pressed meanwhile is refused too, and makes no worktree', async () => {
    fakeClaude('turn');
    fake.answer('tickets', [planned()]);
    const a = app();
    await ready(a);
    fake.slow('cancel', 1000);
    const cancelling = a.cancelTicket(ref());
    await vi.waitFor(() => expect(ran('cancel')).toBe(true));
    await a.startTicket(ref());
    expect(errors(a).at(-1)).toBe('This ticket is being cancelled. Wait for it to finish.');
    await cancelling;
    expect(ran('start-work')).toBe(false);
  });

  it('a refused close: no button while it runs, and it comes back as soon as it ends (H3)', async () => {
    fakeClaude('turn');
    fake.answer('tickets', [started({ stage: 'pushed', prUrl: PR })]);
    const a = app();
    await ready(a);
    expect(buttonLabels(posted, ref())).toEqual(['Close ticket']);
    fake.slow('close', 500);
    fake.answer('close', { code: 1, stdout: '', stderr: 'the pull request is still open' });
    const closing = a.closeTicket(ref());
    await vi.waitFor(() => expect(ran('close')).toBe(true));
    expect(buttonLabels(posted, ref())).toEqual([]);
    await closing;
    expect(buttonLabels(posted, ref())).toEqual(['Close ticket']);
    expect(errors(a).at(-1)).toContain('the pull request is still open');
  });
});
