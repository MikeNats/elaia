import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/server/app';
import { commandLine } from '@/server/features/setup/addTool';
import { handshake, handshakeNow } from '@/server/services/tools/plugin';
import { cardKey, cardLine, MAIN_CHAT } from '@/shared';
import { createStore } from '@/server/store/saved';
import { FAKE_CLAUDE, fakeClaude } from '../../../../support/fakeClaude';
import { fakePlugin } from '../../../../support/fakePlugin';

const FAKE = fileURLToPath(new URL('../../../../fixtures/fake-mcp-plugin.mjs', import.meta.url));
let project: string;
let settings: Settings;
let claude: ReturnType<typeof fakeClaude>;

const app = () =>
  createApp({
    store: createStore(mkdtempSync(path.join(tmpdir(), 'elaia-addtool-store-'))),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    isLeader: () => true,
    now: () => '2026-10-17T10:00:00Z',
  });
const main = () => ({ project, thread: MAIN_CHAT });
const typed = (dir: string) => `${process.execPath} ${FAKE} --dir ${dir}`;
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const lines = (a: App) => a.store.threads.read(main()).map((e) => `${e.kind}: ${e.text}`);
// The card's id for the last line you typed.
const cardId = (a: App) =>
  a.store.threads
    .read(main())
    .findLast((e) => e.actions?.some((x) => x.kind === 'run-plugin'))
    ?.actions?.find((x) => x.kind === 'run-plugin')?.value ?? '';
// You type the line, then press Run it on its card.
async function typeAndRun(a: App, text: string) {
  await a.send(main(), text);
  await a.runPlugin(project, cardId(a));
}

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-addtool-project-')));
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

describe('telling Elaia the plugin command in the chat', { timeout: 20_000 }, () => {
  it('asks for one when it knows none, takes your typed command, and saves the tool', async () => {
    const fake = fakePlugin('faketool');
    fake.answer('detect', { installed: true });
    const a = app();
    await a.addProject(project);
    expect(lines(a).at(-1)).toContain('type its plugin command or path here');
    await typeAndRun(a, typed(fake.dir));
    expect(a.store.plugins.list()).toEqual([
      { id: 'faketool', command: process.execPath, args: [FAKE, '--dir', fake.dir], env: {} },
    ]);
    expect(a.store.projects.get(project)?.tool).toBe('faketool');
    expect(lines(a)).toContain('progress: Workflow tool: Fake tool.');
    // The line was for Elaia: no agent saw it.
    expect(claude.calls()).toEqual([]);
  });

  it('says so when the command is not a plugin, and keeps asking', async () => {
    const a = app();
    await a.addProject(project);
    await typeAndRun(a, '/nowhere/not-a-plugin');
    expect(lines(a).at(-2)).toMatch(/^error: That did not answer as an Elaia plugin\./);
    // The tool card comes back under it: one card at a time, and its None button is there.
    expect(lines(a).at(-1)).toMatch(/^approval: /);
    expect(a.store.projects.get(project)?.ask).toBe(true);
    expect(claude.calls()).toEqual([]);
  });
});

describe('a typed line runs only after you say so', { timeout: 20_000 }, () => {
  it('shows a card with the line, and runs nothing until you press Run it', async () => {
    const fake = fakePlugin('faketool');
    const a = app();
    await a.addProject(project);
    await a.send(main(), typed(fake.dir));
    expect(lines(a).slice(-2)).toEqual([
      `you: ${typed(fake.dir)}`,
      `approval: **Run this as the workflow tool plugin?**\n\n\`${typed(fake.dir)}\``,
    ]);
    const card = a.store.threads.read(main()).at(-1);
    expect(card?.actions?.map((x) => x.label)).toEqual(['Run it', 'Cancel']);
    expect(fake.starts()).toEqual([]);
    expect(a.store.plugins.list()).toEqual([]);
    expect(claude.calls()).toEqual([]);
    await a.runPlugin(project, cardId(a));
    expect(fake.starts()).toHaveLength(1);
    expect(a.store.projects.get(project)?.tool).toBe('faketool');
  });

  it('Cancel drops the line: nothing runs, the card is old, and the project still waits', async () => {
    const fake = fakePlugin('faketool');
    const a = app();
    await a.addProject(project);
    await a.send(main(), typed(fake.dir));
    const id = cardId(a);
    a.notRunPlugin(project, id);
    expect(lines(a).at(-1)).toBe(
      'progress: Not run. Type another command, or pick a tool on the card below.',
    );
    await a.runPlugin(project, id);
    expect(lines(a).at(-1)).toBe('error: This card is old. Type the command again.');
    expect(fake.starts()).toEqual([]);
    expect(a.store.projects.get(project)?.ask).toBe(true);
  });

  it('a newer line takes the place of the one before: its card is old', async () => {
    const first = fakePlugin('faketool');
    const second = fakePlugin('faketool');
    const a = app();
    await a.addProject(project);
    await a.send(main(), typed(first.dir));
    const old = cardId(a);
    await a.send(main(), typed(second.dir));
    await a.runPlugin(project, old);
    expect(lines(a).at(-1)).toBe('error: This card is old. Type the command again.');
    await a.runPlugin(project, cardId(a));
    expect(first.starts()).toEqual([]);
    expect(second.starts()).toHaveLength(1);
  });

  it('Run it on a project that got its tool meanwhile changes nothing', async () => {
    const fake = fakePlugin('faketool');
    const a = app();
    await a.addProject(project);
    await a.send(main(), typed(fake.dir));
    await a.useTool(project, 'none');
    await a.runPlugin(project, cardId(a));
    expect(lines(a).at(-1)).toBe(
      'progress: This project already has no workflow tool (you picked None).',
    );
    expect(fake.starts()).toEqual([]);
  });

  it('the 60 s refresh never stops a typed plugin while it still answers Run it', async () => {
    const fake = fakePlugin('faketool');
    // Like many MCP servers, it exits the moment its stdin closes.
    fake.mode('quit');
    fake.slow('describe', 1_000);
    const a = app();
    await a.addProject(project);
    await a.send(main(), typed(fake.dir));
    const run = a.runPlugin(project, cardId(a));
    await new Promise((r) => setTimeout(r, 300));
    await a.refreshAll();
    await run;
    expect(a.store.projects.get(project)?.tool).toBe('faketool');
    expect(fake.starts()).toHaveLength(1);
  });
});

describe('one card at a time, after Run it', { timeout: 20_000 }, () => {
  it('pressed as its button does: one card after it, never an old tool card', async () => {
    const fake = fakePlugin('faketool');
    fake.answer('detect', { installed: false });
    fake.answer('setup-status', [
      { key: 'coder', label: 'Coder agent', done: false, optional: false },
    ]);
    const a = app();
    await a.addProject(project);
    await a.send(main(), typed(fake.dir));
    const run = a.store.threads.read(main()).findLast((e) => cardId(a) && e.actions?.length)!;
    // The button: the card closes first, then Run it.
    a.cardDone(main(), cardKey(run));
    await a.runPlugin(project, cardId(a));
    await new Promise((r) => setTimeout(r, 500));
    await a.refreshAll();
    const kept = a.store.threads.read(main());
    expect(cardLine(kept).waiting).toEqual([]);
    expect(lines(a).some((l) => l.includes('cannot start now'))).toBe(false);
  });
});

describe('typing a plugin command again', { timeout: 20_000 }, () => {
  it('tries it again at once: your own retry does not wait a minute', async () => {
    const fake = fakePlugin('faketool');
    fake.mode('crash', 'not set up yet');
    const a = app();
    await a.addProject(project);
    await typeAndRun(a, typed(fake.dir));
    expect(lines(a).at(-2)).toMatch(/not set up yet/);
    rmSync(path.join(fake.dir, 'crash'));
    await typeAndRun(a, typed(fake.dir));
    expect(a.store.projects.get(project)?.tool).toBe('faketool');
  });

  it('stops the old plugin when its id gets a new command, and forgets it', async () => {
    const first = fakePlugin('faketool');
    const second = fakePlugin('faketool');
    const a = app();
    a.store.plugins.add(first.plugin);
    await handshake(first.plugin);
    const [started] = first.starts();
    expect(alive(started!.pid)).toBe(true);
    // A new project waits for its pick: you type the second plugin, with the same id.
    await a.addProject(project);
    await typeAndRun(a, typed(second.dir));
    expect(a.store.plugins.list()).toEqual([
      { id: 'faketool', command: process.execPath, args: [FAKE, '--dir', second.dir], env: {} },
    ]);
    expect(handshakeNow(first.plugin)).toBeNull();
    await vi.waitFor(() => expect(alive(started!.pid)).toBe(false), { timeout: 5_000 });
  });
});

describe('commandLine', () => {
  it('splits a command, keeping quoted parts whole', () => {
    expect(commandLine(`node "/my dir/plugin.js" --x 'a b'`)).toEqual([
      'node',
      '/my dir/plugin.js',
      '--x',
      'a b',
    ]);
  });
});
