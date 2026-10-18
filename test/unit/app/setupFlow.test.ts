import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/app';
import { CALLS } from '@/contract';
import { PROJECT_THREAD } from '@/shared';
import { createStore } from '@/store';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';

const DONE = 'Setup is complete. Tell me the next feature or epic.';
let project: string;
let settings: Settings;
let fake: ReturnType<typeof fakePlugin>;
let claude: ReturnType<typeof fakeClaude>;

const app = () =>
  createApp({
    store: withPlugin(
      createStore(mkdtempSync(path.join(tmpdir(), 'elaia-flow-store-'))),
      fake.plugin,
    ),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    isLeader: () => true,
    now: () => '2026-10-18T10:00:00Z',
  });
const main = () => ({ project, thread: PROJECT_THREAD });
const texts = (a: App) => a.store.threads.read(main()).map((e) => e.text);
const calls = (tool: string) => fake.calls().filter((c) => c.tool === tool);

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-flow-project-')));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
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

describe('setup, led by the tool', { timeout: 20_000 }, () => {
  it("runs the tool's agent step in the main chat, then counts it as answered", async () => {
    fake.answer('setup-next', {
      said: ['Mapped.'],
      step: { kind: 'agent', id: 'missing', prompt: 'Set the check command.' },
    });
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    expect(texts(a)).toContain('Mapped.');
    await vi.waitFor(() => expect(claude.calls().length).toBeGreaterThan(0), { timeout: 5_000 });
    // After the turn, Elaia asks again with the agent step answered.
    await vi.waitFor(
      () => expect(calls('setup-next').at(-1)?.args).toMatchObject({ answers: { missing: 'ran' } }),
      { timeout: 10_000 },
    );
  });

  it('stop: setup ends with no "complete" line, and is not asked again', async () => {
    fake.answer('setup-next', { said: ['Setup skipped.'], step: { kind: 'stop' } });
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    await a.openThread(main());
    expect(texts(a)).toContain('Setup skipped.');
    expect(texts(a)).not.toContain(DONE);
    expect(calls('setup-next')).toHaveLength(1);
  });

  it('done with nothing to do: not a word', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    expect(calls('setup-next')).toHaveLength(1);
    expect(texts(a)).not.toContain(DONE);
  });

  it('a plugin with no setup calls: Elaia goes on, with no word about it', async () => {
    fake.offer(CALLS.filter((c) => c !== 'setup-next' && c !== 'setup-answer'));
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    await a.setup(project);
    expect(calls('setup-next')).toHaveLength(0);
    expect(a.store.threads.read(main()).filter((e) => e.kind === 'error')).toEqual([]);
  });
});
