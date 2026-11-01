import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type Settings } from '@/server/app';
import { MAIN_CHAT, type ScreenState, type ToWebview } from '@/shared';
import { createStore } from '@/server/store/saved';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';

let project: string;
let fake: ReturnType<typeof fakePlugin>;
let snap: ScreenState | null;
const settings: Settings = {
  plugins: [],
  platform: 'claude',
  agent: 'claude',
  claudePath: FAKE_CLAUDE,
  agentCommand: '',
  permissionMode: 'acceptEdits',
  allowedTools: [],
};
const app = () =>
  createApp({
    store: withPlugin(
      createStore(mkdtempSync(path.join(tmpdir(), 'elaia-clear-store-'))),
      fake.plugin,
    ),
    settings: () => settings,
    post: (m: ToWebview) => {
      if (m.type === 'snapshot') snap = m.snapshot;
    },
    notify: () => undefined,
    isLeader: () => true,
    now: () => '2026-10-23T10:00:00Z',
  });
const main = () => ({ project, thread: MAIN_CHAT });

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-clear-project-')));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  snap = null;
});

describe('Clear', { timeout: 20_000 }, () => {
  it("starts the chat's token count again; the usage log keeps every turn", async () => {
    const claude = fakeClaude('turn');
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    await a.send(main(), 'hello');
    expect(a.store.tokens.read(project)[MAIN_CHAT]).toBeDefined();
    const logged = a.store.usage.since('').length;
    a.clearChat(main());
    expect(a.store.tokens.read(project)[MAIN_CHAT]).toBeUndefined();
    expect(snap?.projects[0]?.chatTokens[MAIN_CHAT]).toBeUndefined();
    expect(a.store.usage.since('')).toHaveLength(logged);
    // The next turn is a fresh agent: a new claude, with no --resume.
    await a.send(main(), 'again');
    expect(claude.calls().at(-1)?.args).not.toContain('--resume');
    expect(claude.spawns()).toHaveLength(2);
  });
});
