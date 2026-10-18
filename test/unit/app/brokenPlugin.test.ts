import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type Settings } from '@/app';
import { pluginList } from '@/plugins';
import { PROJECT_THREAD, type ToWebview } from '@/shared';
import { createStore } from '@/store';
import { FAKE_CLAUDE } from '../../support/fakeClaude';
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
    a.store.views.write(project, { [T]: makeTicket() });
    expect(() => a.load()).not.toThrow();
    await a.refresh(project);
    expect(lastProject()?.error).toContain(
      'The workflow tool "mytool" is not known on this machine',
    );
    expect(lastProject()?.tickets.map((t) => t.id)).toEqual([T]);
    expect(lastProject()?.next).toEqual({});
    expect(texts(a, T)).toEqual([]);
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
    expect(now.problem).toBe('The workflow tool is starting.');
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
