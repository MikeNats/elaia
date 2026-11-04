import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App } from '@/server/app';
import type { Settings } from '@/server/store/inMemory';
import { createStore } from '@/server/store/saved';
import { epicChat, MAIN_CHAT } from '@/shared';
import { FAKE_CLAUDE, fakeClaude } from '../../../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../../../support/fakePlugin';
import { makeTicket } from '../../../../support/ticket';

const STYLE = 'Write short. Cut the filler.';

describe('how the tool wants chats to write', { timeout: 20_000 }, () => {
  let project: string;
  let fake: ReturnType<typeof fakePlugin>;
  let claude: ReturnType<typeof fakeClaude>;
  let made: App[] = [];

  async function start() {
    const settings: Settings = { plugins: [], claudePath: FAKE_CLAUDE, allowedTools: [] };
    const a = createApp({
      store: withPlugin(
        createStore(mkdtempSync(path.join(tmpdir(), 'elaia-style-store-'))),
        fake.plugin,
      ),
      settings: () => settings,
      post: () => undefined,
      notify: () => undefined,
      now: () => new Date().toISOString(),
    });
    made.push(a);
    await a.addProject(project);
    return a;
  }

  const systemPrompt = () => {
    const args = claude.calls()[0]?.args ?? [];
    return args[args.indexOf('--append-system-prompt') + 1] ?? '';
  };

  beforeEach(() => {
    project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-style-project-')));
    fake = fakePlugin();
    fake.answer('detect', { installed: true });
    fake.answer('tickets', []);
    claude = fakeClaude('turn');
  });
  afterEach(async () => {
    await Promise.all(made.map((a) => a.dispose()));
    made = [];
  });

  it('reaches the main chat', async () => {
    fake.answer('chat-style', STYLE);
    const a = await start();
    await a.send({ project, thread: MAIN_CHAT }, 'hello');
    expect(systemPrompt()).toContain(STYLE);
  });

  it('reaches a ticket chat', async () => {
    const ticket = makeTicket();
    fake.answer('tickets', [ticket]);
    fake.answer('chat-style', STYLE);
    const a = await start();
    await a.send({ project, thread: ticket.id }, 'how far?');
    expect(systemPrompt()).toContain(STYLE);
  });

  it('reaches an epic chat', async () => {
    fake.answer('chat-style', STYLE);
    const a = await start();
    await a.send({ project, thread: epicChat('polish') }, 'hello');
    expect(systemPrompt()).toContain(STYLE);
  });

  it('a plugin that offers no chat-style still starts the chat', async () => {
    fake.offer(['describe', 'detect', 'tickets']);
    const a = await start();
    await a.send({ project, thread: MAIN_CHAT }, 'hello');
    expect(claude.calls().length).toBe(1);
    expect(systemPrompt()).not.toContain(STYLE);
  });

  it('a plugin that fails on chat-style still starts the chat', async () => {
    fake.fail('chat-style', 'no style today');
    const a = await start();
    await a.send({ project, thread: MAIN_CHAT }, 'hello');
    expect(claude.calls().length).toBe(1);
  });
});
