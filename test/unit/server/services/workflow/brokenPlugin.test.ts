import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App } from '@/server/app';
import type { Settings } from '@/server/store/settings';
import { pluginList } from '@/server/services/workflow/pluginWorkflow';
import { MAIN_CHAT, type ToClient } from '@/shared';
import { createStore } from '@/server/store/saved';
import { FAKE_CLAUDE, fakeClaude } from '../../../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../../../support/fakePlugin';
import { makeTicket } from '../../../../support/ticket';

let project: string;
let root: string;
let settings: Settings;
let posted: ToClient[];
let fake: ReturnType<typeof fakePlugin>;

const app = () =>
  createApp({
    store: withPlugin(createStore(root), fake.plugin),
    settings: () => settings,
    post: (m) => posted.push(m),
    notify: () => undefined,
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
    claudePath: FAKE_CLAUDE,
    allowedTools: [],
  };
});

describe('a plugin that will not start never stops Elaia', { timeout: 20_000 }, () => {
  it('still lets you add a project: the plugin that works is found', async () => {
    settings.plugins = [GONE];
    const a = app();
    await a.addProject(project);
    expect(a.store.projects.get(project)?.tool).toBe('faketool');
    expect(lastProject()?.tickets.map((t) => t.id)).toEqual([T]);
  });

  it('a project whose tool is gone shows why, keeps its tickets, and closes none', async () => {
    writeFileSync(
      path.join(root, 'projects.json'),
      JSON.stringify([{ path: project, name: 'p', tool: 'mytool', docsDir: 'docs' }]),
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

  it('a tool that breaks after it worked keeps its tickets: no "Ticket closed"', async () => {
    const a = app();
    await a.addProject(project);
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
      JSON.stringify([{ path: project, name: 'p', tool: 'mytool', docsDir: 'docs' }]),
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
      JSON.stringify([{ path: project, name: 'p', tool: 'faketool', docsDir: 'docs' }]),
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
  const ID = '2026-10-13-add-csv-export';
  const WAITS = 'No ticket or epic chat in this project starts an agent until the tool works.';
  const saved = (tool: string) =>
    writeFileSync(
      path.join(root, 'projects.json'),
      JSON.stringify([{ path: project, name: 'p', tool, docsDir: 'docs' }]),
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
    const why = `error: The workflow tool "mytool" is not known on this machine. Add its plugin to elaia.plugins in your User settings. ${WAITS}`;
    expect(lines(a, ID)).toEqual(['you: how far?', why]);
    expect(lines(a, 'epic-publish-polish')).toEqual(['you: plan it', why]);
  });

  it('a broken plugin: no ticket turn runs and it says why; the main chat still runs', async () => {
    const claude = fakeClaude('turn');
    settings.plugins = [GONE];
    saved('mytool');
    const a = app();
    a.load();
    await a.refresh(project);
    await a.push({ project, thread: ID });
    expect(claude.calls()).toEqual([]);
    const said = lines(a, ID).at(-1);
    expect(said).toMatch(/^error: The mytool plugin could not start/);
    expect(said).toContain(WAITS);
    await a.send({ project, thread: MAIN_CHAT }, 'hello');
    expect(claude.calls()).toHaveLength(1);
  });

  it('a plugin still starting is not a failed one: the turn waits for it', async () => {
    const claude = fakeClaude('turn');
    fake.slow('describe', 1_000);
    saved('faketool');
    const a = app();
    a.load();
    await a.send({ project, thread: MAIN_CHAT }, 'hello');
    expect(claude.calls()).toHaveLength(1);
  });

  it('with None picked, the chat still works', async () => {
    const claude = fakeClaude('turn');
    saved('none');
    const a = app();
    a.load();
    await a.send({ project, thread: MAIN_CHAT }, 'hello');
    expect(claude.calls()).toHaveLength(1);
    expect(lines(a, MAIN_CHAT).some((l) => l.includes(WAITS))).toBe(false);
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
