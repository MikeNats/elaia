import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/server/app';
import {
  MAIN_CHAT,
  type Stage,
  type ChatLine,
  type ChatRef,
  type Ticket,
  type ToWebview,
} from '@/shared';
import { createStore } from '@/server/store/saved';
import { buttonLabels } from '../../support/buttons';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

const T = '2026-10-13-add-csv-export';
const WORDS = '/faketool:build T — wait for the result before you reply';
const BUILD_RULE = 'Bash(faketool build *)';
// Every chat still denies this (Elaia's own store): it shows the deny list really was given.
const ALWAYS_DENIED = 'Bash(*ELAIA_STORE*)';
let project: string;
let worktree: string;
let store: ReturnType<typeof createStore>;
let settings: Settings;
let claude: ReturnType<typeof fakeClaude>;
let fake: ReturnType<typeof fakePlugin>;
let made: App[] = [];
let posted: ToWebview[] = [];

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
const main = (): ChatRef => ({ project, thread: MAIN_CHAT });
const lines = (a: App, kind: ChatLine['kind']) =>
  a.store.threads
    .read(ref())
    .filter((e) => e.kind === kind)
    .map((e) => e.text);
const buttons = () => buttonLabels(posted, ref());
// The deny rules claude call n got; '' when it got none, so a "not denied" check cannot pass alone.
const denied = (n: number) => {
  const args = claude.calls()[n]?.args ?? [];
  const at = args.indexOf('--disallowedTools');
  return at < 0 ? '' : (args[at + 1] ?? '');
};
const builds = () => claude.calls().filter((c) => (c.text ?? '').includes(WORDS)).length;
// The plan the tool wrote: with it, the ticket chat gets its Build button.
const planOnDisk = () => {
  const dir = path.join(project, 'docs', 'faketool', T);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'plan.md'), '**Goal:** csv export\n## Task 1\n');
};
const planned = () => makeTicket({ id: T, started: false, stage: 'planned' });
const started = (over: Partial<Ticket> = {}) =>
  makeTicket({ id: T, started: true, stage: 'building', worktree, ...over });

async function ready(a: App) {
  await a.addProject(project);
}

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-build-project-')));
  worktree = path.join(project, '.worktrees', T);
  mkdirSync(worktree, { recursive: true });
  store = createStore(mkdtempSync(path.join(tmpdir(), 'elaia-build-store-')));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('tickets', [planned()]);
  fake.answer('build-prompt', WORDS);
  claude = fakeClaude('turn');
  posted = [];
  settings = {
    plugins: [],
    claudePath: FAKE_CLAUDE,
    allowedTools: [],
  };
});

// No turn of one test may start in the next one.
afterEach(() => {
  for (const a of made) a.dispose();
  made = [];
});

describe('one Build press', { timeout: 20_000 }, () => {
  it('makes the worktree, then the ticket chat runs the Build words there', async () => {
    const a = app();
    await ready(a);
    // What the tool says once the worktree is made.
    fake.answer('tickets', [started({ stage: 'planned' })]);
    await a.startTicket(ref(), T);
    const tools = fake.calls().map((c) => c.tool);
    expect(tools).toContain('start-work');
    expect(claude.calls()).toHaveLength(1);
    expect(claude.calls()[0]?.cwd).toBe(worktree);
    expect(claude.calls()[0]?.text).toContain(WORDS);
    expect(denied(0)).toContain(ALWAYS_DENIED);
    expect(denied(0)).not.toContain(BUILD_RULE);
    // Pressed in its own chat: your line shows once.
    expect(lines(a, 'you')).toEqual(['Build: add csv export']);
  });

  it('ends not ready: no button', async () => {
    const a = app();
    await ready(a);
    fake.answer('tickets', [
      started({ stage: 'reviewing', waitsForYou: 'the review found 2 problems' }),
    ]);
    await a.startTicket(ref(), T);
    expect(builds()).toBe(1);
    expect(buttons()).toEqual([]);
  });

  it('Stop during the Build: no button', async () => {
    const a = app();
    await ready(a);
    fake.answer('tickets', [started({ stage: 'building' })]);
    claude.hang();
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    a.stop(ref());
    await build;
    expect(buttons()).toEqual([]);
  });

  it('a ticket started before, with nothing running, gets no button', async () => {
    fake.answer('tickets', [started({ stage: 'building' })]);
    const a = app();
    await ready(a);
    expect(buttons()).toEqual([]);
    expect(claude.calls()).toHaveLength(0);
  });

  it.each<Stage>(['new', 'planning'])(
    'a started ticket the tool shows as %s gets no button',
    async (stage) => {
      fake.answer('tickets', [started({ stage })]);
      const a = app();
      await ready(a);
      expect(buttons()).toEqual([]);
    },
  );

  it('a started ticket the tool then shows as ready gets Create the PR', async () => {
    fake.answer('tickets', [started({ stage: 'building' })]);
    const a = app();
    await ready(a);
    expect(buttons()).toEqual([]);
    fake.answer('tickets', [started({ stage: 'ready' })]);
    await a.refresh(project);
    expect(buttons()).toEqual(['Create the PR']);
  });

  it('a ready ticket that is no longer ready loses Create the PR in one refresh', async () => {
    fake.answer('tickets', [started({ stage: 'ready' })]);
    const a = app();
    await ready(a);
    expect(buttons()).toEqual(['Create the PR']);
    // New commits came after the check: the tool says it is not ready any more.
    fake.answer('tickets', [started({ stage: 'reviewing' })]);
    await a.refresh(project);
    expect(buttons()).toEqual([]);
  });

  it('a started ticket never builds twice: a late press says so, and nothing runs', async () => {
    fake.answer('tickets', [started({ stage: 'building' })]);
    const a = app();
    await ready(a);
    await a.startTicket(ref(), T);
    expect(lines(a, 'error').at(-1)).toBe('"add csv export" has started. Tell this chat to go on.');
    expect(builds()).toBe(0);
  });

  it('two quick presses make one worktree and one Build turn', async () => {
    planOnDisk();
    const a = app();
    await ready(a);
    expect(buttons()).toEqual(['Build']);
    fake.answer('tickets', [started({ stage: 'planned' })]);
    fake.slow('start-work', 300);
    const first = a.startTicket(ref(), T);
    const second = a.startTicket(ref(), T);
    // No Build shows from the press on, while the worktree is made.
    expect(buttons()).toEqual([]);
    await Promise.all([first, second]);
    expect(fake.calls().filter((c) => c.tool === 'start-work')).toHaveLength(1);
    expect(builds()).toBe(1);
    expect(lines(a, 'you')).toEqual(['Build: add csv export']);
    expect(buttons()).toEqual([]);
  });

  it('a built ticket: Build says so, and nothing runs', async () => {
    fake.answer('tickets', [started({ stage: 'ready' })]);
    const a = app();
    await ready(a);
    await a.startTicket(ref(), T);
    expect(lines(a, 'error')).toContain('"add csv export" is built already.');
    expect(fake.calls().map((c) => c.tool)).not.toContain('build-prompt');
    expect(claude.calls()).toHaveLength(0);
  });

  it('a ticket the tool no longer lists: Build says so, and makes no worktree', async () => {
    const a = app();
    await ready(a);
    fake.answer('tickets', []);
    await a.refresh(project);
    await a.startTicket(main(), T);
    const said = a.store.threads.read(main()).map((e) => e.text);
    expect(said).toContain(`"${T}" is not in the ticket list any more.`);
    expect(fake.calls().map((c) => c.tool)).not.toContain('start-work');
    expect(claude.calls()).toHaveLength(0);
  });

  it('the tool made no worktree after all: no Build turn runs outside it', async () => {
    const a = app();
    await ready(a);
    // The tool still lists the ticket as not started.
    await a.startTicket(ref(), T);
    expect(fake.calls().map((c) => c.tool)).toContain('start-work');
    expect(claude.calls()).toHaveLength(0);
    expect(lines(a, 'error').at(-1)).toContain('is not ready yet');
  });

  it('pressed in the main chat: the ticket chat shows your Build line too', async () => {
    const a = app();
    await ready(a);
    fake.answer('tickets', [started({ stage: 'planned' })]);
    await a.startTicket(main(), T);
    expect(lines(a, 'you')).toEqual(['Build: add csv export']);
    expect(builds()).toBe(1);
  });

  it('while it runs: Close waits; once the turn ended, Close works', async () => {
    const a = app();
    await ready(a);
    fake.answer('tickets', [started({ stage: 'planned' })]);
    const release = claude.hold();
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    await a.closeTicket(ref());
    expect(fake.calls().some((c) => c.tool === 'close')).toBe(false);
    expect(lines(a, 'error').at(-1)).toBe(
      'The chat is still answering. Wait for it, or press Stop, then close the ticket.',
    );
    release();
    await build;
    await a.closeTicket(ref());
    expect(fake.calls().some((c) => c.tool === 'close')).toBe(true);
  });

  it('pressed while the chat answers: it waits its turn, and Close still waits', async () => {
    const a = app();
    await ready(a);
    const release = claude.hold();
    const talk = a.send(ref(), 'hello');
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    fake.answer('tickets', [started({ stage: 'planned' })]);
    await a.startTicket(ref(), T);
    await a.closeTicket(ref());
    expect(fake.calls().some((c) => c.tool === 'close')).toBe(false);
    release();
    await talk;
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(2));
    expect(claude.calls()[1]?.text).toContain(WORDS);
    expect(denied(1)).toContain(ALWAYS_DENIED);
    expect(denied(1)).not.toContain(BUILD_RULE);
    expect(builds()).toBe(1);
  });

  it('Stop while a Build waits its turn: the running turn stops, and the Build runs next', async () => {
    const a = app();
    await ready(a);
    const release = claude.hold();
    const talk = a.send(ref(), 'hello');
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    fake.answer('tickets', [started({ stage: 'planned' })]);
    await a.startTicket(ref(), T);
    a.stop(ref());
    release();
    await talk;
    await vi.waitFor(() => expect(builds()).toBe(1));
  });

  it('Close while the worktree is being made: it says to wait, and nothing closes', async () => {
    const a = app();
    await ready(a);
    fake.slow('start-work', 1500);
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(fake.calls().map((c) => c.tool)).toContain('start-work'));
    await a.closeTicket(ref());
    expect(fake.calls().some((c) => c.tool === 'close')).toBe(false);
    expect(lines(a, 'error').at(-1)).toBe(
      'The worktree is still being made. Wait for it, then close the ticket.',
    );
    await build;
  });

  it('a tool that gives no Build words: one plain line, no worktree made, no agent runs', async () => {
    fake.offer(['describe', 'detect', 'tickets', 'ticket', 'start-work']);
    const a = app();
    await ready(a);
    await a.startTicket(ref(), T);
    expect(fake.calls().map((c) => c.tool)).not.toContain('start-work');
    expect(claude.calls()).toHaveLength(0);
    expect(lines(a, 'error')).toContain(
      'This workflow tool cannot build here. Its plugin may be too old.',
    );
  });

  it('a refused Build keeps its Build button: no coder, then the coder is set', async () => {
    planOnDisk();
    fake.answer('cannot-run-alone', 'No coder agent is set.');
    const a = app();
    await ready(a);
    await a.startTicket(ref(), T);
    expect(lines(a, 'error')).toContain('No coder agent is set.');
    expect(fake.calls().map((c) => c.tool)).not.toContain('start-work');
    expect(buttons()).toEqual(['Build']);
    // No Try again line: the button is the one way to press it again.
    const refused = a.store.threads.read(ref()).findLast((e) => e.kind === 'error');
    expect(refused?.actions).toBeUndefined();
    fake.answer('cannot-run-alone', null);
    // Pressed again, it builds.
    fake.answer('tickets', [started({ stage: 'planned' })]);
    await a.startTicket(ref(), T);
    expect(builds()).toBe(1);
  });

  it('refused when pressed in the main chat: the ticket chat keeps its Build button', async () => {
    planOnDisk();
    fake.answer('cannot-run-alone', 'No coder agent is set.');
    const a = app();
    await ready(a);
    await a.startTicket(main(), T);
    expect(buttons()).toEqual(['Build']);
  });
});

describe('while a Build runs', { timeout: 20_000 }, () => {
  it('close typed while the Build runs is still the step', async () => {
    const a = app();
    await ready(a);
    fake.answer('tickets', [started({ stage: 'planned' })]);
    const release = claude.hold();
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    await a.send(ref(), 'close');
    expect(lines(a, 'error').at(-1)).toContain('The chat is still answering');
    expect(claude.calls()).toHaveLength(1);
    release();
    await build;
  });
});
