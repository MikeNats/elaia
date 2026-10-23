import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApp, type Settings } from '@/app';
import { PROJECT_THREAD, type Snapshot, type ToWebview } from '@/shared';
import { createStore } from '@/store';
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
  autoAdvance: false,
};

describe('slash commands', { timeout: 20_000 }, () => {
  it('a reload keeps the list: the / button works before any new message', async () => {
    fakeClaude('turn');
    const root = mkdtempSync(path.join(tmpdir(), 'elaia-slash-store-'));
    const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-slash-project-')));
    const fake = fakePlugin();
    fake.answer('detect', { installed: true });
    let snap: Snapshot | null = null;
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
    await a.send({ project, thread: PROJECT_THREAD }, 'hello');
    const learned = (snap as Snapshot | null)?.slashCommands?.[project] ?? [];
    expect(learned.length).toBeGreaterThan(0);
    // A new window: nothing sent yet, and the list is there.
    snap = null;
    app().load();
    expect((snap as Snapshot | null)?.slashCommands?.[project]).toEqual(learned);
  });
});
