import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App } from '@/server/app';
import { createStore } from '@/server/store/saved';
import { askSetting, settingsList } from '@/server/services/asks/guardrails/tools/askCommand';
import { askHash } from '@/server/features/settings/guardrails/tools/askCard';
import type { Settings } from '@/server/store/inMemory';
import type { ToClient } from '@/shared';
import { FAKE_CLAUDE } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { buttonLabels, shownButtons } from '../../support/buttons';

const LIST = [
  { key: 'loop', label: 'Stop for your OK?', kind: 'choice', options: ['in', 'on'], value: 'in' },
  { key: 'checksCmd', label: 'Checks command', kind: 'command', value: 'npm test' },
];
const THREAD = 'chat-ask';
let project: string;
let root: string;
let fake: ReturnType<typeof fakePlugin>;
let posted: ToClient[];
let settings: Settings;
const chat = () => ({ project, thread: THREAD });
const ask = (key: string, value: string) =>
  askSetting(createStore(root), project, [key, value], THREAD);

const app = (): App =>
  createApp({
    store: withPlugin(createStore(root), fake.plugin),
    settings: () => settings,
    post: (m) => posted.push(m),
    notify: () => undefined,
    now: () => new Date().toISOString(),
  });

async function ready(): Promise<App> {
  const a = app();
  await a.addProject(project);
  await a.refresh(project);
  return a;
}

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-ask-project-')));
  root = mkdtempSync(path.join(tmpdir(), 'elaia-ask-store-'));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('settings', LIST);
  posted = [];
  settings = { plugins: [], claudePath: FAKE_CLAUDE, allowedTools: [] };
});

describe('a chat asks to change a setting', { timeout: 20_000 }, () => {
  it('the command checks the name and the value, and only records an ask', async () => {
    await ready();
    expect(settingsList(createStore(root), project)).toContain('loop = in');
    expect(ask('colour', 'red')).toMatch(/no setting "colour"/);
    expect(ask('loop', 'maybe')).toMatch(/can be: in, on/);
    expect(ask('loop', 'in')).toMatch(/already in/);
    expect(ask('loop', 'on')).toMatch(/Nothing changes until/);
    expect(createStore(root).asks.get(chat())).toMatchObject({ key: 'loop', value: 'on' });
    expect(fake.calls().some((c) => c.tool === 'set-setting')).toBe(false);
  });

  it('the card shows old → new; Change applies it once, by the click', async () => {
    const a = await ready();
    ask('loop', 'on');
    a.snapshot();
    expect(buttonLabels(posted, chat())).toEqual(['Change', 'Keep it']);
    expect(shownButtons(posted, chat()).says).toContain('in → on');
    const card = a.store.asks.get(chat());
    fake.answer('set-setting', { code: 0, stdout: 'loop: in → on', stderr: '' });
    await a.answerAsk(chat(), true, askHash(card!, 'in'));
    expect(fake.calls().filter((c) => c.tool === 'set-setting')).toHaveLength(1);
    expect(a.store.asks.get(chat())).toBeNull();
    const said = a.store.threads.read(chat()).map((l) => l.text);
    expect(said).toContain('Stop for your OK? is now on.');
  });

  it('Keep, or a card for a value that changed meanwhile, writes nothing', async () => {
    const a = await ready();
    ask('loop', 'on');
    await a.answerAsk(chat(), true, 'old-card');
    ask('loop', 'on');
    await a.answerAsk(chat(), false, '');
    expect(fake.calls().some((c) => c.tool === 'set-setting')).toBe(false);
    const said = a.store.threads.read(chat()).map((l) => l.text);
    expect(said).toContain('The setting changed after the card was made. Nothing was written.');
    expect(said).toContain('Kept as it was.');
  });

  it('a command setting says it runs on the Mac', async () => {
    const a = await ready();
    ask('checksCmd', 'npm run ci');
    a.snapshot();
    expect(shownButtons(posted, chat()).says).toContain(
      '⚠️ This command runs on your Mac for every ticket.',
    );
  });
});
