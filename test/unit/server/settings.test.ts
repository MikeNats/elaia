import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App } from '@/server/app';
import { createStore } from '@/server/store/saved';
import type { Settings } from '@/server/store/settings';
import { ToServerSchema, type ToClient } from '@/shared';
import { FAKE_CLAUDE } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';

const LIST = [
  { key: 'loop', label: 'Stop for your OK?', kind: 'choice', options: ['in', 'on'], value: 'in' },
  { key: 'checksCmd', label: 'Checks command', kind: 'command', value: 'npm test' },
];
let project: string;
let root: string;
let fake: ReturnType<typeof fakePlugin>;
let posted: ToClient[];
let settings: Settings;

const app = (): App =>
  createApp({
    store: withPlugin(createStore(root), fake.plugin),
    settings: () => settings,
    post: (m) => posted.push(m),
    notify: () => undefined,
    now: () => new Date().toISOString(),
  });

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-settings-project-')));
  root = mkdtempSync(path.join(tmpdir(), 'elaia-settings-store-'));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('settings', LIST);
  posted = [];
  settings = { plugins: [], claudePath: FAKE_CLAUDE, allowedTools: [] };
});

describe('settings', { timeout: 20_000 }, () => {
  it('a refresh reads them, shows them, and saves them for the elaia command', async () => {
    const a = app();
    await a.addProject(project);
    await a.refresh(project);
    const snap = posted.filter((m) => m.type === 'snapshot').at(-1);
    const shown = snap?.type === 'snapshot' ? snap.snapshot.projects[0]?.settings : undefined;
    expect(shown).toEqual(LIST);
    expect(createStore(root).settings.get(project)).toEqual(LIST);
  });

  it('a change goes to the tool; its refusal comes back in its words', async () => {
    const a = app();
    await a.addProject(project);
    fake.answer('set-setting', { code: 0, stdout: 'loop: in → on', stderr: '' });
    expect(await a.changeSetting(project, 'loop', 'on')).toBeNull();
    const call = fake.calls().find((c) => c.tool === 'set-setting');
    expect(call?.args).toEqual({ key: 'loop', value: 'on' });
    fake.answer('set-setting', { code: 1, stdout: '', stderr: '"loop" must be one of: in, on\n' });
    expect(await a.changeSetting(project, 'loop', 'maybe')).toBe('"loop" must be one of: in, on');
  });

  it('a project Elaia does not know is refused', async () => {
    expect(await app().changeSetting('/not/here', 'loop', 'on')).toMatch(/not in Elaia/);
  });

  it('HC-T: the screen shows Debug mode as your User settings have it; the switch message is valid', () => {
    const lastSnap = () => {
      const snap = posted.filter((m) => m.type === 'snapshot').at(-1);
      return snap?.type === 'snapshot' ? snap.snapshot : undefined;
    };
    const a = app();
    a.snapshot();
    expect(lastSnap()?.debugMode).toBe(false);
    settings = { ...settings, debugMode: true };
    a.snapshot();
    expect(lastSnap()?.debugMode).toBe(true);
    expect(ToServerSchema.safeParse({ type: 'set-debug-mode', on: true }).success).toBe(true);
    expect(ToServerSchema.safeParse({ type: 'set-debug-mode', on: 'yes' }).success).toBe(false);
  });
});
