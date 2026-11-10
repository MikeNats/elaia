import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App } from '@/server/app';
import type { Settings } from '@/server/store/settings';
import type { ChatRef, Ticket } from '@/shared';
import { createStore } from '@/server/store/saved';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

// You talk to the chat freely. Only "push" and "close", typed alone in a ticket's chat, run a step.

let project: string;
let settings: Settings;
let fake: ReturnType<typeof fakePlugin>;
let claude: ReturnType<typeof fakeClaude>;

const app = () =>
  createApp({
    store: withPlugin(
      createStore(mkdtempSync(path.join(tmpdir(), 'elaia-words-store-'))),
      fake.plugin,
    ),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    now: () => '2026-10-20T10:00:00Z',
  });
const chat = (): ChatRef => ({ project, thread: makeTicket().id });
const yours = (a: App) =>
  a.store.threads
    .read(chat())
    .filter((e) => e.kind === 'you')
    .map((e) => e.text);
const tools = () => fake.calls().map((c) => c.tool);

async function ready(tickets: Ticket[]): Promise<App> {
  fake.answer('tickets', tickets);
  const a = app();
  await a.addProject(project);
  return a;
}

// A planned ticket with its plan written: Build shows on the right.
async function planned(): Promise<App> {
  const file = path.join(project, 'docs', 'faketool', makeTicket().id, 'plan.md');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, '**Goal:** csv export\n## Task 1\n');
  return ready([makeTicket({ started: false, stage: 'planned' })]);
}

const readyTicket = () => ready([makeTicket({ stage: 'ready' })]);
const prOpen = () =>
  ready([makeTicket({ stage: 'ready', prUrl: 'https://github.com/x/shop/pull/47' })]);

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-words-project-')));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  claude = fakeClaude('turn');
  settings = { plugins: [], claudePath: FAKE_CLAUDE, allowedTools: [] };
});

describe('your words in a ticket chat', { timeout: 20_000 }, () => {
  it.each(['not this one please', 'yes', 'ok', 'go', 'ναι', 'Yes!', 'y', '?', '👍'])(
    '"%s" goes to the chat: shown once, one turn, no step',
    async (words) => {
      const a = await readyTicket();
      await a.send(chat(), words);
      expect(tools()).not.toContain('push-prompt');
      expect(yours(a)).toEqual([words]);
      expect(claude.calls()).toHaveLength(1);
      expect(claude.calls()[0]?.text).toContain(words);
    },
  );

  it.each(['Build', 'build!'])('"%s", a button\'s own name, presses nothing now', async (words) => {
    const a = await planned();
    await a.send(chat(), words);
    expect(tools()).not.toContain('start-work');
    expect(claude.calls()).toHaveLength(1);
    expect(claude.calls()[0]?.text).toContain(words);
  });

  it.each(['Create the PR', 'create the pr!'])(
    '"%s", a button\'s own name, presses nothing now',
    async (words) => {
      const a = await readyTicket();
      await a.send(chat(), words);
      expect(tools()).not.toContain('push-prompt');
      expect(claude.calls()).toHaveLength(1);
    },
  );

  it('"Close ticket", a button\'s own name, presses nothing now', async () => {
    const a = await prOpen();
    await a.send(chat(), 'close ticket!');
    expect(tools()).not.toContain('close');
    expect(claude.calls()).toHaveLength(1);
  });

  it('"Merge it" is a message for the chat: there is no such button', async () => {
    const a = await ready([makeTicket({ stage: 'pushed' })]);
    await a.send(chat(), 'Merge it');
    expect(claude.calls()).toHaveLength(1);
    expect(claude.calls()[0]?.text).toContain('Merge it');
  });

  it('a line typed while the chat is busy waits, shows once, and runs no step', async () => {
    const a = await readyTicket();
    const release = claude.hold();
    const first = a.send(chat(), 'why did it stop?');
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    await a.send(chat(), 'ok');
    expect(yours(a)).toEqual(['why did it stop?', 'ok']);
    release();
    await first;
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(2));
    expect(claude.calls()[1]?.text).toContain('ok');
    expect(tools()).not.toContain('push-prompt');
  });

  it.each(['push', ' Push. ', 'PUSH!'])('"%s" typed alone runs that step', async (words) => {
    const a = await readyTicket();
    await a.send(chat(), words);
    expect(tools()).toContain('push-prompt');
  });

  it('close typed alone runs that step', async () => {
    const a = await prOpen();
    await a.send(chat(), 'close');
    expect(tools()).toContain('close');
    expect(claude.calls()).toHaveLength(0);
    expect(yours(a)).toEqual(['close']);
  });

  it('a step word inside a longer line is a message', async () => {
    const a = await readyTicket();
    await a.send(chat(), 'please push it');
    expect(tools()).not.toContain('push-prompt');
    expect(claude.calls()).toHaveLength(1);
  });
});
