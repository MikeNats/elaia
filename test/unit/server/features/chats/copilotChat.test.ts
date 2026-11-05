import { chmodSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App } from '@/server/app';
import type { Settings } from '@/server/store/inMemory';
import { createStore } from '@/server/store/saved';
import { MAIN_CHAT, type ToClient } from '@/shared';
import { FAKE_CLAUDE } from '../../../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../../../support/fakePlugin';

// The setting picks the agent: with "copilot", a chat runs on `copilot --acp` (here a fake).
const FAKE_COPILOT = path.resolve('test/fixtures/fake-acp-agent.mjs');
chmodSync(FAKE_COPILOT, 0o755);

describe('chats on Copilot', { timeout: 20_000 }, () => {
  let project: string;
  let log: string;
  let posted: ToClient[];
  let made: App[] = [];

  async function start(chatAgent?: 'claude' | 'copilot') {
    const settings: Settings = {
      plugins: [],
      claudePath: FAKE_CLAUDE,
      allowedTools: [],
      copilotPath: FAKE_COPILOT,
      ...(chatAgent ? { chatAgent } : {}),
    };
    const fake = fakePlugin();
    fake.answer('detect', { installed: true });
    fake.answer('tickets', []);
    const a = createApp({
      store: withPlugin(
        createStore(mkdtempSync(path.join(tmpdir(), 'elaia-cop-store-'))),
        fake.plugin,
      ),
      settings: () => settings,
      post: (m) => posted.push(m),
      notify: () => undefined,
      now: () => new Date().toISOString(),
    });
    made.push(a);
    await a.addProject(project);
    return a;
  }

  const lastModels = () => {
    const last = posted.filter((m) => m.type === 'snapshot').at(-1);
    return last?.type === 'snapshot' ? last.snapshot.models : undefined;
  };

  beforeEach(() => {
    project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-cop-project-')));
    log = path.join(project, 'prompts.log');
    vi.stubEnv('FAKE_ACP_LOG', log);
    posted = [];
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await Promise.all(made.map((a) => a.dispose()));
    made = [];
  });

  it("answers the main chat, with Elaia's rules at the start", async () => {
    const a = await start('copilot');
    await a.send({ project, thread: MAIN_CHAT }, 'hello');
    const thread = a.store.threads.read({ project, thread: MAIN_CHAT });
    expect(thread.map((l) => l.text)).toContain('Hello world.');
    expect(readFileSync(log, 'utf8')).toContain('hello');
  });

  it('shows no Claude models to pick', async () => {
    const a = await start('copilot');
    await a.refresh(project);
    expect(lastModels()).toEqual([]);
  });

  it('Claude, the default, still shows its models', async () => {
    const a = await start();
    await a.refresh(project);
    expect(lastModels()?.length).toBeGreaterThan(0);
  });

  const lastName = () => {
    const last = posted.filter((m) => m.type === 'snapshot').at(-1);
    return last?.type === 'snapshot' ? last.snapshot.agentName : undefined;
  };

  // A reply keeps the name of who wrote it, so a later switch does not rename old replies.
  it('names Copilot on the screen and on its replies', async () => {
    const a = await start('copilot');
    await a.send({ project, thread: MAIN_CHAT }, 'hello');
    expect(lastName()).toBe('Copilot');
    const reply = a.store.threads
      .read({ project, thread: MAIN_CHAT })
      .find((l) => l.kind === 'agent');
    expect(reply?.agent).toBe('Copilot');
  });

  it('names Claude, the default', async () => {
    const a = await start();
    await a.refresh(project);
    expect(lastName()).toBe('Claude');
  });
});
