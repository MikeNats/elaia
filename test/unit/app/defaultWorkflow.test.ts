import { existsSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App, type Settings } from '@/app';
import { cardLine, PROJECT_THREAD, type ThreadEntry } from '@/shared';
import { createStore } from '@/store';
import { FAKE_CLAUDE } from '../../support/fakeClaude';
import { fakePlugin } from '../../support/fakePlugin';

const FAKE = fileURLToPath(new URL('../../fixtures/fake-mcp-plugin.mjs', import.meta.url));
const NODE = process.execPath;
let project: string;
let root: string;
let settings: Settings;

const app = () =>
  createApp({
    store: createStore(root),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    isLeader: () => true,
    now: () => '2026-10-18T10:00:00Z',
  });
const main = () => ({ project, thread: PROJECT_THREAD });
const kept = (a: App) => a.store.threads.read(main());
const lines = (a: App) => kept(a).map((e) => `${e.kind}: ${e.text}`);
const labels = (e: ThreadEntry | undefined) => e?.actions?.map((x) => x.label) ?? [];
// The cards still in line in the main chat, the open one first.
const inLine = (a: App) => {
  const { open, waiting } = cardLine(kept(a));
  return open < 0 ? [] : [open, ...waiting].map((i) => kept(a)[i]!);
};
const settle = () => new Promise((r) => setTimeout(r, 500));
const CHOICE = ['Use the default workflow', 'I have my own'];

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-default-project-')));
  root = mkdtempSync(path.join(tmpdir(), 'elaia-default-store-'));
  settings = {
    plugins: [],
    platform: 'claude',
    agent: 'claude',
    claudePath: FAKE_CLAUDE,
    agentCommand: '',
    permissionMode: 'acceptEdits',
    allowedTools: [],
    autoAdvance: false,
    defaultWorkflow: { plugin: '/nowhere/default-plugin', install: '' },
  };
});

describe('a new project: the default workflow, or your own', { timeout: 30_000 }, () => {
  it('asks default or your own, and nothing else', async () => {
    const a = app();
    await a.addProject(project);
    expect(inLine(a).map(labels)).toEqual([CHOICE]);
  });

  it('I have my own: waits for your plugin command or path', async () => {
    const a = app();
    await a.addProject(project);
    await a.pickTool(project);
    const line = inLine(a);
    expect(line).toHaveLength(1);
    expect(line[0]?.text).toContain('type its plugin command or path');
    expect(labels(line[0])).toContain('None');
  });

  it('the default, already on this machine: no install, and setup starts with your yes', async () => {
    const fake = fakePlugin('faketool');
    // A slow first setup step: it says it works on it.
    fake.slow('setup-next', 2500);
    const marker = path.join(root, 'installed');
    settings.defaultWorkflow = {
      plugin: `${NODE} ${FAKE} --dir ${fake.dir}`,
      install: `"${NODE}" -e "require('fs').writeFileSync(process.argv[1], 'x')" "${marker}"`,
    };
    const a = app();
    await a.addProject(project);
    await a.useDefault(project);
    await settle();
    expect(a.store.projects.get(project)?.tool).toBe('faketool');
    expect(existsSync(marker)).toBe(false);
    const next = fake.calls().find((c) => c.tool === 'setup-next');
    expect(next?.args).toMatchObject({ go: true });
    expect(lines(a)).toContain('progress: Setting up… this can take a few minutes.');
    expect(lines(a).at(-1)).toBe('progress: Setup is complete. Tell me the next feature or epic.');
  });

  it('the default, not on this machine: installs it first, then uses it', async () => {
    const fake = fakePlugin('faketool');
    fake.mode('crash', 'not installed yet');
    const crash = path.join(fake.dir, 'crash');
    settings.defaultWorkflow = {
      plugin: `${NODE} ${FAKE} --dir ${fake.dir}`,
      install: `"${NODE}" -e "require('fs').rmSync(process.argv[1])" "${crash}"`,
    };
    const a = app();
    await a.addProject(project);
    await a.useDefault(project);
    await settle();
    expect(lines(a).some((l) => l.startsWith('progress: Installing the default workflow'))).toBe(
      true,
    );
    expect(a.store.projects.get(project)?.tool).toBe('faketool');
  });

  it('an install that fails: says why, and the first card comes back', async () => {
    settings.defaultWorkflow = {
      plugin: '/nowhere/plugin',
      install: `"${NODE}" -e "process.exit(3)"`,
    };
    const a = app();
    await a.addProject(project);
    await a.useDefault(project);
    expect(lines(a).some((l) => l.includes('The install stopped (exit 3)'))).toBe(true);
    expect(inLine(a).map(labels)).toEqual([CHOICE]);
    expect(a.store.projects.get(project)?.tool ?? null).toBe(null);
  });
});
