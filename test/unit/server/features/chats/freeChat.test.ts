import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App } from '@/server/app';
import type { Settings } from '@/server/store/settings';
import { createStore } from '@/server/store/saved';
import { MAIN_CHAT, type ChatRef } from '@/shared';
import { FAKE_CLAUDE, fakeClaude } from '../../../../support/fakeClaude';
import { fakePlugin, FAKE_INFO, withPlugin } from '../../../../support/fakePlugin';
import { makeTicket } from '../../../../support/ticket';

const STYLE = 'Write short. Cut the filler.';

// A free chat (the main chat, or one from +) is Claude Code with a persona: no pop-ups, the
// tool's setup words, the persona, and nothing else (his call, 2026-11-08).
describe('a free chat runs like Claude Code, with the persona', { timeout: 20_000 }, () => {
  let project: string;
  let root: string;
  let fake: ReturnType<typeof fakePlugin>;
  let claude: ReturnType<typeof fakeClaude>;
  let made: App[] = [];

  function make() {
    const settings: Settings = { plugins: [], claudePath: FAKE_CLAUDE, allowedTools: [] };
    const a = createApp({
      store: withPlugin(createStore(root), fake.plugin),
      settings: () => settings,
      post: () => undefined,
      notify: () => undefined,
      now: () => new Date().toISOString(),
    });
    made.push(a);
    return a;
  }
  async function start() {
    const a = make();
    await a.addProject(project);
    return a;
  }

  const args = () => claude.calls()[0]?.args ?? [];
  const flag = (name: string) => (args().includes(name) ? args()[args().indexOf(name) + 1] : null);
  const free: [string, (a: App) => ChatRef][] = [
    ['the main chat', () => ({ project, thread: MAIN_CHAT })],
    ['a chat from +', (a) => a.newChat(project)],
  ];

  beforeEach(() => {
    project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-free-project-')));
    root = mkdtempSync(path.join(tmpdir(), 'elaia-free-store-'));
    fake = fakePlugin();
    fake.answer('detect', { installed: true });
    fake.answer('tickets', [makeTicket()]);
    fake.answer('chat-style', STYLE);
    claude = fakeClaude('turn');
  });
  afterEach(async () => {
    await Promise.all(made.map((a) => a.dispose()));
    made = [];
  });

  it.each(free)(
    '%s: no pop-ups, the plugin words, the tool setup words and the persona, nothing more',
    async (_, ref) => {
      const a = await start();
      await a.send(ref(a), 'hello');
      const rules = flag('--append-system-prompt') ?? '';
      expect(rules).toContain('Never use AskUserQuestion');
      expect(rules).toContain(FAKE_INFO.chatRules);
      expect(rules).toContain(STYLE);
      // "Build an Elaia plugin for X" needs nothing more from you.
      expect(rules).toContain('elaia plugin-guide');
      expect(rules).toContain('Never change the tool');
      for (const gone of [
        'Epics:',
        'Settings and rules are mine',
        'elaia recall',
        'Never name the workflow tool',
        'Never tell me to type a command',
      ]) {
        expect(rules).not.toContain(gone);
      }
    },
  );

  it.each(free)('%s: no command and no folder is denied, only the pop-up tool', async (_, ref) => {
    const a = await start();
    await a.send(ref(a), 'hello');
    expect(flag('--disallowedTools')).toBe('AskUserQuestion');
  });

  it('the word epic keeps every tool', async () => {
    const a = await start();
    await a.send({ project, thread: MAIN_CHAT }, 'write an epic for search');
    expect(flag('--tools')).toBeNull();
  });

  it('a ticket chat keeps its limits: risky commands and the store stay blocked', async () => {
    const a = await start();
    await a.send({ project, thread: makeTicket().id }, 'how far?');
    const denied = flag('--disallowedTools') ?? '';
    expect(denied).toContain('sudo');
    expect(denied).toContain(root);
  });

  it('a broken tool: a free chat still starts, a ticket chat does not', async () => {
    writeFileSync(
      path.join(root, 'projects.json'),
      JSON.stringify([{ path: project, name: 'p', tool: 'mytool', docsDir: 'docs' }]),
    );
    const a = make();
    a.load();
    await a.send({ project, thread: makeTicket().id }, 'how far?');
    expect(claude.calls()).toHaveLength(0);
    await a.send({ project, thread: MAIN_CHAT }, 'hello');
    expect(claude.calls()).toHaveLength(1);
  });
});
