import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type Settings } from '@/app';
import { pluginList } from '@/plugins';
import { PROJECT_THREAD, type ToWebview } from '@/shared';
import { createStore } from '@/store';
import { FAKE_GLAFKA, fakeGlafkaDir } from '../../support/fakeGlafka';
import { FAKE_CLAUDE } from '../../support/fakeClaude';
import { makeGlafkaTicket } from '../../support/ticket';
import { glafkaPlugin, withPlugin } from '../../support/plugins';

let project: string;
let root: string;
let settings: Settings;
let posted: ToWebview[];

const app = () =>
  createApp({
    store: withPlugin(createStore(root), glafkaPlugin(FAKE_GLAFKA)),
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
  mkdirSync(path.join(project, '.glafka'));
  posted = [];
  const fake = fakeGlafkaDir();
  fake.answer('poreia', { contract: 1, tickets: [makeGlafkaTicket()] });
  fake.answer('audit', { schema: 3, tickets: [], byRole: [] });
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
    expect(card?.actions?.map((x) => x.label)).toEqual(['Use glafka', 'Pick another']);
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

describe('pluginList', () => {
  const builtIn = { id: 'glafka', command: 'node', args: ['g.cjs'], env: { A: '1' } };
  it('adds env to a built-in plugin when your entry has its id and no command', () => {
    expect(pluginList([builtIn], [{ id: 'glafka', args: [], env: { GLAFKA_BIN: '/x' } }])).toEqual([
      { ...builtIn, env: { A: '1', GLAFKA_BIN: '/x' } },
    ]);
  });
  it('replaces a built-in plugin when your entry has a command, and drops an entry with none', () => {
    const yours = { id: 'glafka', command: 'mine', args: [], env: {} };
    expect(pluginList([builtIn], [yours, { id: 'other', args: [], env: {} }])).toEqual([yours]);
  });
});
