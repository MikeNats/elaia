import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App, type Settings } from '@/server/app';
import { createStore } from '@/server/store/saved';
import { MAIN_CHAT } from '@/shared';
import { FAKE_CLAUDE, fakeClaude } from '../../../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../../../support/fakePlugin';
import { makeTicket } from '../../../../support/ticket';

let project: string;
let root: string;
let settings: Settings;
let fake: ReturnType<typeof fakePlugin>;

const app = () =>
  createApp({
    store: withPlugin(createStore(root), fake.plugin),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    isLeader: () => true,
    now: () => '2026-10-17T10:00:00Z',
  });

const main = () => ({ project, thread: MAIN_CHAT });
const cards = (a: App) =>
  a.store.threads.read(main()).filter((e) => e.actions?.some((x) => x.kind === 'use-tool'));
const buttons = (a: App) => (cards(a).at(-1)?.actions ?? []).map((x) => x.label);
const hasTrustOrSetup = (a: App) =>
  a.store.threads
    .read(main())
    .some((e) => e.actions?.some((x) => x.kind === 'trust' || x.kind === 'setup'));
const tickets = (a: App) => a.ticket({ project, thread: '2026-10-13-add-csv-export' });

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-pick-project-')));
  root = mkdtempSync(path.join(tmpdir(), 'elaia-pick-store-'));
  fake = fakePlugin();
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

describe('picking the workflow tool when you add a project', { timeout: 20_000 }, () => {
  it('says which tool the repo uses, and waits for your pick before anything else', async () => {
    fake.answer('detect', { installed: true });
    const a = app();
    await a.addProject(project);
    expect(cards(a).at(-1)?.text).toContain('This repo uses Fake tool.');
    expect(buttons(a)).toEqual(['Use Fake tool', 'Pick another']);
    expect(tickets(a)).toBeNull();
    expect(hasTrustOrSetup(a)).toBe(false);
    await a.useTool(project, 'faketool');
    expect(a.store.projects.get(project)).toMatchObject({
      tool: 'faketool',
      docsDir: 'docs/faketool',
    });
    expect(tickets(a)?.id).toBe('2026-10-13-add-csv-export');
  });

  it('asks which tool when none is set up, and offers None', async () => {
    const a = app();
    await a.addProject(project);
    expect(cards(a).at(-1)?.text).toContain('Your own workflow tool');
    expect(buttons(a)).toEqual(['Fake tool', 'None']);
    await a.pickTool(project);
    expect(buttons(a)).toEqual(['Fake tool', 'None']);
  });

  it('with None: no tickets and no setup card, and the chat still works', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'none');
    expect(a.store.projects.get(project)?.tool).toBe('none');
    expect(tickets(a)).toBeNull();
    expect(
      a.store.threads.read(main()).some((e) => e.actions?.some((x) => x.kind === 'setup')),
    ).toBe(false);
  });

  it('does not offer a plugin with no detect as the tool this repo uses', async () => {
    fake.offer(['describe', 'tickets']);
    const a = app();
    await a.addProject(project);
    expect(cards(a).at(-1)?.text).toContain('Your own workflow tool');
    expect(buttons(a)).toEqual(['Fake tool', 'None']);
  });
});

describe('a project added before tools were picked', { timeout: 20_000 }, () => {
  const T = '2026-10-12-old-ticket';

  it.each([
    ['an entry with only its path and name', { path: '', name: 'p' }],
    ['an entry with no tool', { path: '', name: 'p', tool: null, docsDir: null, ask: false }],
  ])('%s waits for your pick: nothing is saved quietly, no ticket closes', async (_, entry) => {
    fake.answer('detect', { installed: true });
    writeFileSync(path.join(root, 'projects.json'), JSON.stringify([{ ...entry, path: project }]));
    const a = app();
    a.store.notebooks.write(
      { project, thread: T },
      { stage: 'planned', ticket: makeTicket({ id: T }), history: [] },
    );
    a.load();
    await a.refresh(project);
    expect(cards(a).at(-1)?.text).toContain('This repo uses Fake tool.');
    expect(a.store.projects.get(project)?.tool).toBeNull();
    expect(tickets(a)).toBeNull();
    expect(a.store.threads.read({ project, thread: T }).map((e) => e.text)).toEqual([]);
  });

  it('takes a typed line as the plugin command, not as a message for the agent', async () => {
    const claude = fakeClaude('turn');
    writeFileSync(
      path.join(root, 'projects.json'),
      JSON.stringify([{ path: project, name: 'p', tool: null, docsDir: null, ask: false }]),
    );
    const a = app();
    a.load();
    await a.send(main(), '/nowhere/not-a-plugin');
    expect(a.store.threads.read(main()).at(-1)?.text).toContain('Run this as the workflow tool');
    expect(claude.calls()).toEqual([]);
  });
});

describe('a project still waiting for its pick runs no agent', { timeout: 20_000 }, () => {
  const T = '2026-10-13-add-csv-export';
  const EPIC = 'epic-publish-polish';
  const PICK_FIRST = "error: Pick this project's workflow tool in the main chat first.";
  const lines = (a: App, thread: string) =>
    a.store.threads.read({ project, thread }).map((e) => `${e.kind}: ${e.text}`);

  it.each([
    ['added before tools were picked', { tool: null, ask: false }],
    ['just added, the card not answered yet', { tool: null, ask: true }],
  ])('%s: a ticket or epic chat keeps your line and says why', async (_, entry) => {
    const claude = fakeClaude('turn');
    writeFileSync(
      path.join(root, 'projects.json'),
      JSON.stringify([{ path: project, name: 'p', docsDir: null, ...entry }]),
    );
    const a = app();
    a.load();
    await a.send({ project, thread: T }, 'fix it');
    await a.send({ project, thread: EPIC }, 'plan it');
    expect(claude.calls()).toEqual([]);
    expect(lines(a, T)).toEqual(['you: fix it', PICK_FIRST]);
    expect(lines(a, EPIC)).toEqual(['you: plan it', PICK_FIRST]);
  });
});

describe('a plugin that never answers', { timeout: 20_000 }, () => {
  it('holds the card up for about 5 seconds, then shows as still starting', async () => {
    // It connects, then never answers describe.
    const hung = fakePlugin('hungtool');
    hung.slow('describe', 60_000);
    hung.mode('quit');
    const a = app();
    a.store.plugins.add(hung.plugin);
    const started = Date.now();
    await a.addProject(project);
    expect(Date.now() - started).toBeLessThan(8_000);
    expect(buttons(a)).toEqual(['Fake tool', 'None']);
    expect(cards(a).at(-1)?.text).toContain('- The hungtool plugin is still starting.');
  });
});

describe('an old Use or None button', { timeout: 20_000 }, () => {
  it('never switches the tool of a project that has one, and closes no ticket', async () => {
    fake.answer('detect', { installed: true });
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    expect(tickets(a)?.id).toBe('2026-10-13-add-csv-export');
    await a.useTool(project, 'none');
    expect(a.store.projects.get(project)?.tool).toBe('faketool');
    const said = a.store.threads.read(main()).map((e) => `${e.kind}: ${e.text}`);
    expect(said.at(-1)).toBe('progress: This project already uses Fake tool.');
    expect(tickets(a)?.id).toBe('2026-10-13-add-csv-export');
    const ticketLines = a.store.threads.read({ project, thread: '2026-10-13-add-csv-export' });
    expect(ticketLines.map((e) => e.text)).not.toContain('Ticket closed');
  });
});

describe('a project waiting for its pick', { timeout: 20_000 }, () => {
  it('gets the card back when Clear hid it, after a restart', async () => {
    const a = app();
    await a.addProject(project);
    a.clearChat(main());
    const b = app();
    b.load();
    b.openThread(main());
    await b.refresh(project);
    const thread = b.store.threads.read(main());
    const sinceClear = thread.slice(thread.findLastIndex((e) => e.kind === 'cleared') + 1);
    const card = sinceClear.find((e) => e.actions?.some((x) => x.kind === 'use-tool'));
    expect(card?.text).toContain('Your own workflow tool');
    expect(cards(b).length).toBe(2);
  });
});
