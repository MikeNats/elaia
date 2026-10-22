import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createApp, type HookResult, type Settings } from '@/app';
import { PROJECT_THREAD } from '@/shared';
import { createStore } from '@/store';
import { FAKE_CLAUDE } from '../../support/fakeClaude';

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
const FILE = '/repo/.git/hooks/commit-msg';
const NOTE = `Elaia could not add its git hook that removes AI co-author lines: this repo already has its own commit-msg hook (${FILE}).`;
const dir = (prefix: string) => realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));

// The hook itself is faked here: no git runs in this file.
function appWith(result: HookResult, root = dir('elaia-hook-store-')) {
  const gitHook = vi.fn(async () => result);
  const app = createApp({
    store: createStore(root),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    isLeader: () => true,
    now: () => '2026-10-22T10:00:00Z',
    gitHook,
  });
  return { app, gitHook, root };
}
const notes = (app: ReturnType<typeof appWith>['app'], project: string) =>
  app.store.threads.read({ project, thread: PROJECT_THREAD }).filter((e) => e.text === NOTE);

describe("Elaia's git hook in each project", () => {
  it('is added when a project is added, and again for every project when Elaia loads', async () => {
    const one = dir('elaia-hook-one-');
    const { app, gitHook, root } = appWith({ kind: 'ours' });
    await app.addProject(one);
    expect(gitHook).toHaveBeenCalledWith(one);
    const again = appWith({ kind: 'ours' }, root);
    again.app.load();
    await vi.waitFor(() => expect(again.gitHook).toHaveBeenCalledWith(one));
    expect(notes(again.app, one)).toEqual([]);
  });

  it("another tool's hook: the main chat says so once, not on every load", async () => {
    const project = dir('elaia-hook-theirs-');
    const { app, root } = appWith({ kind: 'foreign', file: FILE });
    await app.addProject(project);
    await vi.waitFor(() => expect(notes(app, project)).toHaveLength(1));
    for (let i = 0; i < 2; i++) {
      const later = appWith({ kind: 'foreign', file: FILE }, root);
      later.app.load();
      await vi.waitFor(() => expect(later.gitHook).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(notes(later.app, project)).toHaveLength(1);
    }
  });
});
