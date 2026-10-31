import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/server/app';
import {
  cardLine,
  MAIN_CHAT,
  type Stage,
  type ChatLine,
  type ChatRef,
  type Ticket,
} from '@/shared';
import { createStore } from '@/server/store/saved';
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

const app = () => {
  const a = createApp({
    store: withPlugin(store, fake.plugin),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    isLeader: () => true,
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
const openCard = (a: App) => {
  const all = a.store.threads.read(ref());
  return all[cardLine(all).open] ?? null;
};
// The ticket chat's cards in line, the open one first.
const inLine = (a: App) => {
  const all = a.store.threads.read(ref());
  const { open, waiting } = cardLine(all);
  return open < 0 ? [] : [open, ...waiting].map((i) => all[i]!);
};
// The deny rules claude call n got; '' when it got none, so a "not denied" check cannot pass alone.
const denied = (n: number) => {
  const args = claude.calls()[n]?.args ?? [];
  const at = args.indexOf('--disallowedTools');
  return at < 0 ? '' : (args[at + 1] ?? '');
};
const builds = () => claude.calls().filter((c) => c.stdin.includes(WORDS)).length;
// The plan the tool wrote: with it, the ticket chat gets its Build card.
const planOnDisk = () => {
  const dir = path.join(project, 'docs', 'faketool', T);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'plan.md'), '**Goal:** csv export\n## Task 1\n');
};
// Presses a card's Build button as the panel does: the card closes first.
const pressBuild = async (a: App) => {
  const card = openCard(a);
  const build = card?.actions?.find((x) => x.kind === 'start');
  if (!card || !build) throw new Error('no Build button is open');
  await a.press(ref(), card, build);
};
const buildButton = (a: App) => openCard(a)?.actions?.find((x) => x.kind === 'start');
const planned = () => makeTicket({ id: T, started: false, stage: 'planned' });
const started = (over: Partial<Ticket> = {}) =>
  makeTicket({ id: T, started: true, stage: 'building', worktree, ...over });

async function ready(a: App) {
  await a.addProject(project);
  await a.useTool(project, 'faketool');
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

// No turn of one test may start in the next one.
afterEach(() => {
  for (const a of made) a.dispose();
  made = [];
});

describe('one Build press', { timeout: 20_000 }, () => {
  it('makes the worktree, then the ticket chat runs the Build words there, with the build right', async () => {
    const a = app();
    await ready(a);
    // What the tool says once the worktree is made.
    fake.answer('tickets', [started({ stage: 'planned' })]);
    await a.startTicket(ref(), T);
    const tools = fake.calls().map((c) => c.tool);
    expect(tools).toContain('start-work');
    expect(claude.calls()).toHaveLength(1);
    expect(claude.calls()[0]?.cwd).toBe(worktree);
    expect(claude.calls()[0]?.stdin).toContain(WORDS);
    expect(denied(0)).toContain(ALWAYS_DENIED);
    expect(denied(0)).not.toContain(BUILD_RULE);
    // Pressed in its own chat: your line shows once.
    expect(lines(a, 'you')).toEqual(['Build: add csv export']);
  });

  it('ends not ready: one Continue card, with the tool reason', async () => {
    const a = app();
    await ready(a);
    fake.answer('tickets', [
      started({ stage: 'reviewing', waitsForYou: 'the review found 2 problems' }),
    ]);
    await a.startTicket(ref(), T);
    expect(builds()).toBe(1);
    const card = openCard(a);
    expect(card?.actions?.map((x) => x.label)).toEqual(['Continue']);
    expect(card?.text).toContain('the review found 2 problems');
    expect(inLine(a)).toHaveLength(1);
  });

  it('Stop during the Build: one Continue card', async () => {
    fake.answer('tickets', [started({ stage: 'building' })]);
    const a = app();
    await ready(a);
    claude.hang();
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    a.stop(ref());
    await build;
    expect(inLine(a).map((e) => e.actions?.map((x) => x.label))).toEqual([['Continue']]);
  });

  it('a ticket started before, with nothing running, gets the Continue card at once', async () => {
    fake.answer('tickets', [started({ stage: 'building' })]);
    const a = app();
    await ready(a);
    expect(openCard(a)?.actions?.map((x) => x.label)).toEqual(['Continue']);
    expect(claude.calls()).toHaveLength(0);
  });

  it.each<Stage>(['new', 'planning'])(
    'a started ticket the tool shows as %s gets no Continue card',
    async (stage) => {
      fake.answer('tickets', [started({ stage })]);
      const a = app();
      await ready(a);
      expect(inLine(a)).toEqual([]);
    },
  );

  it('a Continue card that no longer fits goes: the tool says ready', async () => {
    fake.answer('tickets', [started({ stage: 'building' })]);
    const a = app();
    await ready(a);
    expect(openCard(a)?.actions?.map((x) => x.label)).toEqual(['Continue']);
    fake.answer('tickets', [started({ stage: 'ready' })]);
    await a.refresh(project);
    const kinds = inLine(a).flatMap((e) => e.actions?.map((x) => x.kind) ?? []);
    expect(kinds).not.toContain('start');
  });

  it('a Ready card that no longer fits goes, and Continue shows, in one refresh', async () => {
    fake.answer('tickets', [started({ stage: 'building' })]);
    const a = app();
    await ready(a);
    fake.answer('tickets', [started({ stage: 'ready' })]);
    await a.refresh(project);
    expect(openCard(a)?.actions?.map((x) => x.label)).toContain('Create the PR');
    // New commits came after the check: the tool says it is not ready any more.
    fake.answer('tickets', [started({ stage: 'reviewing' })]);
    await a.refresh(project);
    expect(inLine(a).map((e) => e.actions?.map((x) => x.label))).toEqual([['Continue']]);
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

  it('pressed in the main chat: the ticket chat shows your Continue line too', async () => {
    fake.answer('tickets', [started({ stage: 'building' })]);
    const a = app();
    await ready(a);
    await a.startTicket(main(), T);
    expect(lines(a, 'you')).toEqual(['Continue: add csv export']);
    expect(builds()).toBe(1);
  });

  it('while it runs: Close waits, a second Build does nothing, a message waits its turn', async () => {
    const a = app();
    await ready(a);
    fake.answer('tickets', [started({ stage: 'planned' })]);
    const release = claude.hold();
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    await a.closeTicket(ref());
    expect(fake.calls().some((c) => c.tool === 'close')).toBe(false);
    expect(lines(a, 'error').at(-1)).toContain('The build is still running');
    await a.startTicket(ref(), T);
    await a.send(ref(), 'how is it going?');
    release();
    await build;
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(2));
    expect(claude.calls()[1]?.stdin).toContain('how is it going?');
    // You tell the chat what to do: a message is not kept from the tool's steps.
    expect(denied(1)).toContain(ALWAYS_DENIED);
    expect(denied(1)).not.toContain(BUILD_RULE);
  });

  it('once the Build ends, the message that waited runs; Close waits for that message, not a build', async () => {
    const a = app();
    await ready(a);
    fake.answer('tickets', [started({ stage: 'planned' })]);
    const release = claude.hold();
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    await a.send(ref(), 'how is it going?');
    // The message's agent answers late, so Close is pressed while it runs.
    claude.slow(1500);
    release();
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(2));
    await a.closeTicket(ref());
    expect(fake.calls().some((c) => c.tool === 'close')).toBe(false);
    expect(lines(a, 'error').at(-1)).toBe(
      'The chat is still answering. Wait for it, or press Stop, then close the ticket.',
    );
    await build;
    await a.closeTicket(ref());
    expect(fake.calls().some((c) => c.tool === 'close')).toBe(true);
  });

  it('pressed while the chat answers: it waits its turn, keeps its right, and Close still waits', async () => {
    // The tool shows its coder working: no Continue card, so `send` goes straight to the chat.
    fake.answer('tickets', [started({ stage: 'building', working: true })]);
    const a = app();
    await ready(a);
    const release = claude.hold();
    const talk = a.send(ref(), 'hello');
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    await a.startTicket(ref(), T);
    // Pressed again while it waits: still one Build.
    await a.startTicket(ref(), T);
    await a.closeTicket(ref());
    expect(fake.calls().some((c) => c.tool === 'close')).toBe(false);
    release();
    await talk;
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(2));
    expect(claude.calls()[1]?.stdin).toContain(WORDS);
    expect(denied(1)).toContain(ALWAYS_DENIED);
    expect(denied(1)).not.toContain(BUILD_RULE);
    expect(builds()).toBe(1);
  });

  it('Stop while a Build waits its turn: the Build goes too, so one Stop is enough', async () => {
    fake.answer('tickets', [started({ stage: 'building', working: true })]);
    const a = app();
    await ready(a);
    const release = claude.hold();
    const talk = a.send(ref(), 'hello');
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    await a.startTicket(ref(), T);
    a.stop(ref());
    release();
    await talk;
    expect(builds()).toBe(0);
    expect(claude.calls()).toHaveLength(1);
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

  it('a Build that waits for Trust: a second press adds none, and Trust runs one Build', async () => {
    writeFileSync(path.join(project, '.mcp.json'), '{"mcpServers":{"db":{"command":"npx db"}}}');
    fake.answer('tickets', [started({ stage: 'building' })]);
    const a = app();
    await ready(a);
    await a.startTicket(ref(), T);
    await a.startTicket(ref(), T);
    expect(claude.calls()).toHaveLength(0);
    const trust = a.store.threads
      .read(main())
      .flatMap((e) => e.actions ?? [])
      .find((x) => x.kind === 'trust');
    await a.trust(project, trust?.value ?? '');
    expect(builds()).toBe(1);
  });

  it('a Build that waits for Trust: Stop takes it out, then Trust runs no Build and Close works', async () => {
    writeFileSync(path.join(project, '.mcp.json'), '{"mcpServers":{"db":{"command":"npx db"}}}');
    fake.answer('tickets', [started({ stage: 'building' })]);
    const a = app();
    await ready(a);
    await a.startTicket(ref(), T);
    a.stop(ref());
    expect(lines(a, 'progress').filter((t) => t === 'Stopped.')).toHaveLength(1);
    // Close now waits only for Trust (no tool command runs before it), not for a build.
    await a.closeTicket(ref());
    expect(lines(a, 'error').at(-1)).not.toContain('The build is still running');
    expect(lines(a, 'error').at(-1)).toContain('not trusted yet');
    const trust = a.store.threads
      .read(main())
      .flatMap((e) => e.actions ?? [])
      .find((x) => x.kind === 'trust');
    await a.trust(project, trust?.value ?? '');
    expect(builds()).toBe(0);
    await a.closeTicket(ref());
    expect(fake.calls().some((c) => c.tool === 'close')).toBe(true);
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

  it('a refused Build keeps a Build button: no coder, then the coder is set', async () => {
    planOnDisk();
    fake.answer('cannot-run-alone', 'No coder agent is set.');
    const a = app();
    await ready(a);
    await pressBuild(a);
    expect(lines(a, 'error')).toContain('No coder agent is set.');
    expect(fake.calls().map((c) => c.tool)).not.toContain('start-work');
    fake.answer('cannot-run-alone', null);
    expect(buildButton(a)).toBeDefined();
    // Pressed again, it builds.
    fake.answer('tickets', [started({ stage: 'planned' })]);
    await pressBuild(a);
    expect(builds()).toBe(1);
  });

  it('refused when pressed in the main chat: the ticket chat keeps its Build card', async () => {
    planOnDisk();
    fake.answer('cannot-run-alone', 'No coder agent is set.');
    const a = app();
    await ready(a);
    await a.startTicket(main(), T);
    expect(buildButton(a)?.label).toBe('Build');
  });

  it('a refused Build keeps a Build button: not trusted, then Trust', async () => {
    writeFileSync(path.join(project, '.mcp.json'), '{"mcpServers":{"db":{"command":"npx db"}}}');
    planOnDisk();
    const a = app();
    await ready(a);
    await pressBuild(a);
    expect(lines(a, 'error').join('\n')).toContain('not trusted yet');
    const trust = a.store.threads
      .read(main())
      .flatMap((e) => e.actions ?? [])
      .find((x) => x.kind === 'trust');
    await a.trust(project, trust?.value ?? '');
    expect(buildButton(a)).toBeDefined();
  });

  it('is never read-only, even while the tool still shows a coder running', async () => {
    fake.answer('tickets', [started({ stage: 'building', builder: 'running', working: true })]);
    const a = app();
    await ready(a);
    await a.startTicket(ref(), T);
    expect(claude.calls()[0]?.env.ELAIA_READ_ONLY).toBe('0');
  });
});
