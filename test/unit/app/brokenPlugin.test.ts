import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App, type Settings } from '@/app';
import { pluginList } from '@/plugins';
import { PROJECT_THREAD, type ToWebview } from '@/shared';
import { createStore } from '@/store';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

let project: string;
let root: string;
let settings: Settings;
let posted: ToWebview[];
let fake: ReturnType<typeof fakePlugin>;

const app = () =>
  createApp({
    store: withPlugin(createStore(root), fake.plugin),
    settings: () => settings,
    post: (m) => posted.push(m),
    notify: () => undefined,
    isLeader: () => true,
    now: () => '2026-10-17T10:00:00Z',
  });
const lastProject = () => {
  const snap = posted.filter((m) => m.type === 'snapshot').at(-1);
  return snap?.type === 'snapshot' ? snap.snapshot.projects[0] : undefined;
};
const GONE = { id: 'mytool', command: '/nowhere/mytool-plugin', args: [], env: {} };

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-broken-project-')));
  root = mkdtempSync(path.join(tmpdir(), 'elaia-broken-store-'));
  posted = [];
  // The tool that works: set up in this project, with one ticket.
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('tickets', [makeTicket()]);
  settings = {
    plugins: [],
    platform: 'claude',
    agent: 'claude',
    claudePath: FAKE_CLAUDE,
    agentCommand: '',
    permissionMode: 'acceptEdits',
    allowedTools: [],
    autoAdvance: false,
  };
});

describe('a plugin that will not start never stops Elaia', { timeout: 20_000 }, () => {
  it('still lets you add a project: the card offers the tools that work and says which do not', async () => {
    settings.plugins = [GONE];
    const a = app();
    await a.addProject(project);
    const card = a.store.threads
      .read({ project, thread: PROJECT_THREAD })
      .findLast((e) => e.actions?.some((x) => x.kind === 'use-tool'));
    expect(card?.actions?.map((x) => x.label)).toEqual(['Use Fake tool', 'Pick another']);
    expect(card?.text).toContain('The mytool plugin could not start');
  });

  it('a project whose tool is gone shows why, with no tickets, and never runs another tool', async () => {
    writeFileSync(
      path.join(root, 'projects.json'),
      JSON.stringify([{ path: project, name: 'p', tool: 'mytool', docsDir: 'docs', ask: false }]),
    );
    const a = app();
    expect(() => a.load()).not.toThrow();
    await a.refresh(project);
    expect(lastProject()?.error).toContain(
      'The workflow tool "mytool" is not known on this machine',
    );
    expect(lastProject()?.tickets).toEqual([]);
  });

  it('a broken plugin listed in your settings shows its error, and Elaia keeps going', async () => {
    settings.plugins = [GONE];
    writeFileSync(
      path.join(root, 'projects.json'),
      JSON.stringify([{ path: project, name: 'p', tool: 'mytool', docsDir: 'docs', ask: false }]),
    );
    const a = app();
    expect(() => a.load()).not.toThrow();
    await a.refresh(project);
    expect(lastProject()?.error).toContain('The mytool plugin could not start');
  });
});

describe('no agent turns while the project has no working tool', { timeout: 20_000 }, () => {
  const FAKE = fileURLToPath(new URL('../../fixtures/fake-mcp-plugin.mjs', import.meta.url));
  const ID = '2026-10-13-add-csv-export';
  const WAITS = 'No chat in this project starts an agent until the tool works.';
  const saved = (tool: string) =>
    writeFileSync(
      path.join(root, 'projects.json'),
      JSON.stringify([{ path: project, name: 'p', tool, docsDir: 'docs', ask: false }]),
    );
  const lines = (a: App, thread: string) =>
    a.store.threads.read({ project, thread }).map((e) => `${e.kind}: ${e.text}`);

  it('a tool not known here: a ticket or epic chat keeps your line and says why', async () => {
    const claude = fakeClaude('turn');
    saved('mytool');
    const a = app();
    a.load();
    await a.send({ project, thread: ID }, 'how far?');
    await a.send({ project, thread: 'epic-publish-polish' }, 'plan it');
    expect(claude.calls()).toEqual([]);
    const why = `error: The workflow tool "mytool" is not known on this machine. Type its plugin command in the main chat. ${WAITS}`;
    expect(lines(a, ID)).toEqual(['you: how far?', why]);
    expect(lines(a, 'epic-publish-polish')).toEqual(['you: plan it', why]);
  });

  it('a broken plugin: the main chat starts no agent, and a button turn neither', async () => {
    const claude = fakeClaude('turn');
    settings.plugins = [GONE];
    saved('mytool');
    const a = app();
    a.load();
    await a.send({ project, thread: PROJECT_THREAD }, 'hello');
    await a.push({ project, thread: ID });
    expect(claude.calls()).toEqual([]);
    const said = lines(a, PROJECT_THREAD);
    expect(said[0]).toBe('you: hello');
    expect(said[1]).toMatch(/^error: The mytool plugin could not start/);
    expect(said[1]).toContain(WAITS);
    expect(lines(a, ID).at(-1)).toContain(WAITS);
  });

  it('still takes the plugin command you type for a tool not known here, then chats', async () => {
    const claude = fakeClaude('turn');
    saved('faketool');
    const a = createApp({
      store: createStore(root),
      settings: () => settings,
      post: () => undefined,
      notify: () => undefined,
      isLeader: () => true,
      now: () => '2026-10-17T10:00:00Z',
    });
    a.load();
    await a.send(
      { project, thread: PROJECT_THREAD },
      `${process.execPath} ${FAKE} --dir ${fake.dir}`,
    );
    expect(a.store.plugins.list().map((p) => p.id)).toEqual(['faketool']);
    expect(claude.calls()).toEqual([]);
    await a.send({ project, thread: PROJECT_THREAD }, 'hello');
    expect(claude.calls()).toHaveLength(1);
  });

  it('with None picked, the chat still works', async () => {
    const claude = fakeClaude('turn');
    saved('none');
    const a = app();
    a.load();
    await a.send({ project, thread: PROJECT_THREAD }, 'hello');
    expect(claude.calls()).toHaveLength(1);
    expect(lines(a, PROJECT_THREAD).some((l) => l.includes(WAITS))).toBe(false);
  });
});

describe('pluginList', () => {
  const builtIn = { id: 'faketool', command: 'node', args: ['f.cjs'], env: { A: '1' } };
  it('adds env to a built-in plugin when your entry has its id and no command', () => {
    expect(pluginList([builtIn], [{ id: 'faketool', args: [], env: { TOOL_BIN: '/x' } }])).toEqual([
      { ...builtIn, env: { A: '1', TOOL_BIN: '/x' } },
    ]);
  });
  it('replaces a built-in plugin when your entry has a command, and drops an entry with none', () => {
    const yours = { id: 'faketool', command: 'mine', args: [], env: {} };
    expect(pluginList([builtIn], [yours, { id: 'other', args: [], env: {} }])).toEqual([yours]);
  });
});
