import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/server/app';
import { CALLS } from '@/server/services/tools/calls';
import { answeredMark, MAIN_CHAT } from '@/shared';
import { createStore } from '@/server/store/saved';
import { FAKE_CLAUDE, fakeClaude } from '../../../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../../../support/fakePlugin';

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
const main = () => ({ project, thread: MAIN_CHAT });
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

  it('a card that held setup goes away: the next refresh goes on with setup', async () => {
    const ask = (id: string) => ({
      said: [],
      step: { kind: 'ask', id, text: `Question ${id}?`, choices: [{ id: 'ok', label: 'OK' }] },
    });
    fake.answer('setup-next', ask('first'));
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    expect(texts(a)).toContain('Question first?');
    // Elaia drops that card (it no longer fits): nothing is open, and setup must not stop.
    const card = a.store.threads.read(main()).findLast((e) => e.text === 'Question first?')!;
    a.store.threads.append(main(), [answeredMark('2026-10-18T10:00:01Z', card, true)]);
    fake.answer('setup-next', ask('second'));
    await a.refresh(project);
    expect(texts(a)).toContain('Question second?');
  });

  it('no Trust card while setup is under way: setup keeps what it writes trusted', async () => {
    fake.answer('setup-next', {
      said: [],
      step: { kind: 'ask', id: 'first', text: 'Question?', choices: [{ id: 'ok', label: 'OK' }] },
    });
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    writeFileSync(path.join(project, '.mcp.json'), '{"mcpServers":{"db":{"command":"npx db"}}}');
    await a.refresh(project);
    const kinds = a.store.threads.read(main()).flatMap((e) => (e.actions ?? []).map((x) => x.kind));
    expect(kinds).not.toContain('trust');
  });

  it('a quick setup step says nothing about working on it', async () => {
    fake.answer('setup-next', {
      said: [],
      step: { kind: 'ask', id: 'g', text: 'Guardrails?', choices: [{ id: 'skip', label: 'Skip' }] },
    });
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    await a.setupStep(project, 'g', 'skip');
    expect(texts(a).some((t) => t.startsWith('Setting up…'))).toBe(false);
  });
});
