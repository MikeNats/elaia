import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createApp, type Settings } from '@/server/app';
import { MAIN_CHAT, type ScreenState, type ToWebview } from '@/shared';
import { createStore } from '@/server/store/saved';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';

const settings: Settings = {
  plugins: [],
  platform: 'claude',
  agent: 'claude',
  claudePath: FAKE_CLAUDE,
  agentCommand: '',
  permissionMode: 'acceptEdits',
  allowedTools: [],
};

describe('slash commands', { timeout: 20_000 }, () => {
  it('a reload keeps the list: the / button works before any new message', async () => {
    fakeClaude('turn');
    const root = mkdtempSync(path.join(tmpdir(), 'elaia-slash-store-'));
    const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-slash-project-')));
    const fake = fakePlugin();
    fake.answer('detect', { installed: true });
    let snap: ScreenState | null = null;
    const app = () =>
      createApp({
        store: withPlugin(createStore(root), fake.plugin),
        settings: () => settings,
        post: (m: ToWebview) => {
          if (m.type === 'snapshot') snap = m.snapshot;
        },
        notify: () => undefined,
        isLeader: () => true,
        now: () => '2026-10-23T10:00:00Z',
      });
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    await a.send({ project, thread: MAIN_CHAT }, 'hello');
    const learned = (snap as ScreenState | null)?.slashCommands?.[project] ?? [];
    expect(learned.length).toBeGreaterThan(0);
    // A new window: nothing sent yet, and the list is there.
    snap = null;
    app().load();
    expect((snap as ScreenState | null)?.slashCommands?.[project]).toEqual(learned);
  });

  it('opening a chat with no list yet: Elaia asks Claude for it at once, and saves it', async () => {
    const claude = fakeClaude('turn');
    const root = mkdtempSync(path.join(tmpdir(), 'elaia-slash-store-'));
    const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-slash-project-')));
    const fake = fakePlugin();
    fake.answer('detect', { installed: true });
    let snap: ScreenState | null = null;
    const a = createApp({
      store: withPlugin(createStore(root), fake.plugin),
      settings: () => settings,
      post: (m: ToWebview) => {
        if (m.type === 'snapshot') snap = m.snapshot;
      },
      notify: () => undefined,
      isLeader: () => true,
      now: () => '2026-10-23T10:00:00Z',
    });
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    a.openThread({ project, thread: MAIN_CHAT });
    await vi.waitFor(() =>
      expect((snap as ScreenState | null)?.slashCommands?.[project]?.length).toBeGreaterThan(0),
    );
    expect(a.store.commands.read(project)?.length).toBeGreaterThan(0);
    expect(claude.calls()[0]?.args).toEqual(expect.arrayContaining(['--model', 'haiku']));
    // Known now: opening again asks nothing.
    a.openThread({ project, thread: MAIN_CHAT });
    await new Promise((r) => setTimeout(r, 300));
    expect(claude.calls()).toHaveLength(1);
  });

  it('a repo you have not trusted: no Claude starts there for the list', async () => {
    const claude = fakeClaude('turn');
    const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-slash-project-')));
    writeFileSync(path.join(project, '.mcp.json'), '{"mcpServers":{"db":{"command":"npx db"}}}');
    const fake = fakePlugin();
    fake.answer('detect', { installed: true });
    const a = createApp({
      store: withPlugin(
        createStore(mkdtempSync(path.join(tmpdir(), 'elaia-slash-store-'))),
        fake.plugin,
      ),
      settings: () => settings,
      post: () => undefined,
      notify: () => undefined,
      isLeader: () => true,
      now: () => '2026-10-23T10:00:00Z',
    });
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    a.openThread({ project, thread: MAIN_CHAT });
    await new Promise((r) => setTimeout(r, 300));
    expect(claude.calls()).toHaveLength(0);
  });
});
