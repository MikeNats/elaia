import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/app';
import { pluginList } from '@/plugins';
import { PROJECT_THREAD, type ToWebview } from '@/shared';
import { createStore, projectKey } from '@/store';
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
const T = makeTicket().id;
const texts = (a: ReturnType<typeof app>, thread: string) =>
  a.store.threads.read({ project, thread }).map((e) => e.text);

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

  it('says why an entry of yours with no command and an unknown id is not used', async () => {
    settings.plugins = [{ id: 'othertool', args: [], env: { TOOL_BIN: '/x' } }];
    const a = app();
    await a.addProject(project);
    const card = a.store.threads
      .read({ project, thread: PROJECT_THREAD })
      .findLast((e) => e.actions?.some((x) => x.kind === 'use-tool'));
    expect(card?.text).toContain(
      'The plugin "othertool" in your settings has no command, and no plugin you added has this id',
    );
  });

  it('a project whose tool is gone shows why, keeps its tickets, and closes none', async () => {
    writeFileSync(
      path.join(root, 'projects.json'),
      JSON.stringify([{ path: project, name: 'p', tool: 'mytool', docsDir: 'docs', ask: false }]),
    );
    const a = app();
    a.store.notebooks.write(
      { project, thread: T },
      { stage: 'planned', ticket: makeTicket({ id: T }), history: [] },
    );
    expect(() => a.load()).not.toThrow();
    await a.refresh(project);
    expect(lastProject()?.error).toContain(
      'The workflow tool "mytool" is not known on this machine',
    );
    expect(lastProject()?.tickets.map((t) => t.id)).toEqual([T]);
    expect(texts(a, T)).toEqual([]);
  });

  it("just updated, its tool gone: the old file's open tickets show, and nothing is written (H12)", async () => {
    writeFileSync(
      path.join(root, 'projects.json'),
      JSON.stringify([{ path: project, name: 'p', tool: 'mytool', docsDir: 'docs', ask: false }]),
    );
    const old = path.join(root, 'tickets', `${projectKey(project)}.json`);
    mkdirSync(path.dirname(old), { recursive: true });
    const closed = makeTicket({ id: '2026-10-12-closed', stage: 'closed' });
    writeFileSync(old, JSON.stringify({ [T]: makeTicket({ id: T }), [closed.id]: closed }));
    const a = app();
    a.load();
    await a.refresh(project);
    expect(lastProject()?.error).toContain(
      'The workflow tool "mytool" is not known on this machine',
    );
    expect(lastProject()?.tickets.map((t) => t.id)).toEqual([T]);
    expect(texts(a, T)).toEqual([]);
    expect(existsSync(old)).toBe(true);
    expect(a.store.notebooks.read({ project, thread: T })).toBeNull();
  });

  it('a tool that breaks after it worked keeps its tickets: no "Ticket closed"', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    expect(lastProject()?.tickets.map((t) => t.id)).toEqual([T]);
    // Your settings now give it a command that does not start.
    settings.plugins = [{ ...GONE, id: 'faketool' }];
    await a.refresh(project);
    expect(lastProject()?.error).toContain('The faketool plugin could not start');
    expect(lastProject()?.tickets.map((t) => t.id)).toEqual([T]);
    expect(texts(a, T)).not.toContain('Ticket closed');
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

describe('a plugin that is still starting', { timeout: 20_000 }, () => {
  const savedTool = () =>
    writeFileSync(
      path.join(root, 'projects.json'),
      JSON.stringify([{ path: project, name: 'p', tool: 'faketool', docsDir: 'docs', ask: false }]),
    );

  it('gives a stand-in with no tickets at once, then refreshes the project when it answers', async () => {
    savedTool();
    const a = app();
    a.load();
    const now = a.workflowFor(project);
    expect(now.problem).toBe('The faketool plugin is still starting.');
    await expect(now.tickets(project)).resolves.toEqual([]);
    await vi.waitFor(() => expect(lastProject()?.tickets[0]?.id).toBe(makeTicket().id), {
      timeout: 5_000,
    });
    expect(a.workflowFor(project).problem).toBeUndefined();
  });

  it('a refresh waits for the handshake: no error, the tickets come from the tool', async () => {
    savedTool();
    const a = app();
    a.load();
    await a.refresh(project);
    expect(lastProject()?.error).toBeNull();
    expect(lastProject()?.tickets[0]?.id).toBe(makeTicket().id);
  });
});

describe('no agent turns while the project has no working tool', { timeout: 20_000 }, () => {
  const FAKE = fileURLToPath(new URL('../../fixtures/fake-mcp-plugin.mjs', import.meta.url));
  const ID = '2026-10-13-add-csv-export';
  const WAITS = 'No chat in this project starts an agent until the tool works.';
  const TYPE_AGAIN = 'Type its plugin command again in the main chat, or pick another tool.';
  const typed = (dir: string) => `${process.execPath} ${FAKE} --dir ${dir}`;
  const lastCard = (a: App, kind: string) =>
    a.store.threads
      .read({ project, thread: PROJECT_THREAD })
      .findLast((e) => e.actions?.some((x) => x.kind === kind));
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

  it('a broken plugin: a main-chat line is asked about as its command, a button turn waits', async () => {
    const claude = fakeClaude('turn');
    settings.plugins = [GONE];
    saved('mytool');
    const a = app();
    a.load();
    await a.refresh(project);
    await a.send({ project, thread: PROJECT_THREAD }, 'hello');
    await a.push({ project, thread: ID });
    expect(claude.calls()).toEqual([]);
    expect(lines(a, PROJECT_THREAD).slice(-2)).toEqual([
      'you: hello',
      'approval: **Run this as the workflow tool plugin?**\n\n`hello`',
    ]);
    const said = lines(a, ID).at(-1);
    expect(said).toMatch(/^error: The mytool plugin could not start/);
    expect(said).toContain(`${WAITS} ${TYPE_AGAIN}`);
  });

  it('a saved plugin that failed: the pick card, then your typed command takes its place', async () => {
    const claude = fakeClaude('turn');
    fake.answer('detect', { installed: false });
    saved('mytool');
    const a = app();
    a.store.plugins.add({ ...GONE, command: '/moved/away/mytool-plugin' });
    a.load();
    await a.refresh(project);
    const card = lastCard(a, 'use-tool');
    expect(card?.text).toContain('uses the workflow tool "mytool", whose plugin cannot start now.');
    expect(card?.text).toContain('- The mytool plugin could not start');
    expect(card?.actions?.map((x) => x.label)).toEqual(['Fake tool', 'None']);
    const again = fakePlugin('mytool');
    await a.send({ project, thread: PROJECT_THREAD }, typed(again.dir));
    await a.runPlugin(project, lastCard(a, 'run-plugin')?.actions?.[0]?.value ?? '');
    const mine = a.store.plugins.list().filter((p) => p.id === 'mytool');
    expect(mine).toEqual([
      { id: 'mytool', command: process.execPath, args: [FAKE, '--dir', again.dir], env: {} },
    ]);
    expect(a.store.projects.get(project)?.tool).toBe('mytool');
    expect(lines(a, PROJECT_THREAD)).toContain('progress: Workflow tool: Fake tool.');
    expect(claude.calls()).toEqual([]);
    await a.send({ project, thread: PROJECT_THREAD }, 'hello');
    expect(claude.calls()).toHaveLength(1);
  });

  it('a tool you picked whose plugin fails later: the card shows again', async () => {
    fake.answer('detect', { installed: false });
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    // Your settings now give it a command that does not start, and they come first.
    settings.plugins = [{ ...GONE, id: 'faketool' }];
    await a.refresh(project);
    const cards = a.store.threads
      .read({ project, thread: PROJECT_THREAD })
      .filter((e) => e.actions?.some((x) => x.kind === 'use-tool'));
    expect(cards).toHaveLength(2);
    expect(cards[1]?.text).toContain('"faketool", whose plugin cannot start now.');
    // A typed command for it cannot win over your settings: Elaia says so.
    await a.send({ project, thread: PROJECT_THREAD }, typed(fakePlugin('faketool').dir));
    await a.runPlugin(project, lastCard(a, 'run-plugin')?.actions?.[0]?.value ?? '');
    expect(lines(a, PROJECT_THREAD).at(-1)).toBe(
      'error: Your User settings give the plugin "faketool" another command, and they come first. Change or remove it there (elaia.plugins).',
    );
  });

  it('a plugin still starting is not a failed one: no card, and the turn waits for it', async () => {
    const claude = fakeClaude('turn');
    fake.slow('describe', 1_000);
    saved('faketool');
    const a = app();
    a.load();
    await a.send({ project, thread: PROJECT_THREAD }, 'hello');
    expect(claude.calls()).toHaveLength(1);
    expect(lastCard(a, 'run-plugin')).toBeUndefined();
    expect(lastCard(a, 'use-tool')).toBeUndefined();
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
    const card = a.store.threads
      .read({ project, thread: PROJECT_THREAD })
      .findLast((e) => e.actions?.some((x) => x.kind === 'run-plugin'));
    await a.runPlugin(project, card?.actions?.[0]?.value ?? '');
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
