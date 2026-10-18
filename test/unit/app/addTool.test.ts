import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/app';
import { commandLine } from '@/app/addTool';
import { handshake, handshakeNow } from '@/plugins';
import { PROJECT_THREAD } from '@/shared';
import { createStore } from '@/store';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin } from '../../support/fakePlugin';

const FAKE = fileURLToPath(new URL('../../fixtures/fake-mcp-plugin.mjs', import.meta.url));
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
const main = () => ({ project, thread: PROJECT_THREAD });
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
    autoAdvance: false,
  };
});

describe('telling Elaia the plugin command in the chat', { timeout: 20_000 }, () => {
  it('asks for one when it knows none, takes your typed command, and saves the tool', async () => {
    const fake = fakePlugin('faketool');
    fake.answer('detect', { installed: true });
    const a = app();
    await a.addProject(project);
    expect(lines(a).at(-1)).toContain('Or type its plugin command here');
    await a.send(main(), `${process.execPath} ${FAKE} --dir ${fake.dir}`);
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
    await a.send(main(), '/nowhere/not-a-plugin');
    expect(lines(a).at(-1)).toMatch(/^error: That did not answer as an Elaia plugin\./);
    expect(a.store.projects.get(project)?.ask).toBe(true);
    expect(claude.calls()).toEqual([]);
  });
});

describe('typing a plugin command again', { timeout: 20_000 }, () => {
  it('tries it again at once: your own retry does not wait a minute', async () => {
    const fake = fakePlugin('faketool');
    fake.mode('crash', 'not set up yet');
    const a = app();
    await a.addProject(project);
    await a.send(main(), typed(fake.dir));
    expect(lines(a).at(-1)).toMatch(/not set up yet/);
    rmSync(path.join(fake.dir, 'crash'));
    await a.send(main(), typed(fake.dir));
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
    await a.send(main(), typed(second.dir));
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
