import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App, type Settings } from '@/server/app';
import { MAIN_CHAT } from '@/shared';
import { createStore } from '@/server/store/saved';
import { FAKE_CLAUDE, fakeClaude } from '../../../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../../../support/fakePlugin';
import { makeTicket } from '../../../../support/ticket';

// Show me (2026-10-31): the chat draws a message as a picture, in the chat. An agent with a
// show-me command asks through it; any other gets the same plain words.

let project: string;
let claude: ReturnType<typeof fakeClaude>;
const main = () => ({ project, thread: MAIN_CHAT });
const MESSAGE = 'The plan:\n1. read the map\n2. draw the day';

async function ready(): Promise<App> {
  const fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('tickets', [makeTicket()]);
  const settings: Settings = {
    plugins: [],
    platform: 'claude',
    agent: 'claude',
    claudePath: FAKE_CLAUDE,
    agentCommand: '',
    permissionMode: 'acceptEdits',
    allowedTools: [],
  };
  const a = createApp({
    store: withPlugin(createStore(mkdtempSync(path.join(tmpdir(), 'elaia-showme-'))), fake.plugin),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    isLeader: () => true,
    now: () => '2026-10-31T10:00:00Z',
  });
  await a.addProject(project);
  await a.useTool(project, 'faketool');
  // A first turn: the chat learns the agent's / commands.
  await a.send(main(), 'hello');
  return a;
}

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-showme-project-')));
});

describe('Show me', { timeout: 30_000 }, () => {
  it('H4: one turn with the message, in plain words, when the agent has no show-me', async () => {
    claude = fakeClaude('turn');
    const a = await ready();
    await a.showMe(main(), MESSAGE);
    const stdin = claude.calls()[1]?.stdin ?? '';
    expect(stdin).toContain('Draw this as a small picture here in the chat');
    expect(stdin).toContain('> 2. draw the day');
    expect(stdin).not.toContain('/show-me');
    const yours = a.store.threads.read(main()).filter((e) => e.kind === 'you');
    expect(yours.at(-1)?.text).toBe('Show me: The plan: 1. read the map 2. draw the day');
  });

  it('H4: an agent with a show-me command is asked through it', async () => {
    claude = fakeClaude('showme');
    const a = await ready();
    await a.showMe(main(), MESSAGE);
    expect(claude.calls()[1]?.stdin ?? '').toContain('/show-me Draw this as a small picture');
  });
});
