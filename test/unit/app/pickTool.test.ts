import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App, type Settings } from '@/app';
import { createStore } from '@/store';
import { PROJECT_THREAD } from '@/shared';
import { FAKE_GLAFKA, fakeGlafkaDir } from '../../support/fakeGlafka';
import { FAKE_CLAUDE } from '../../support/fakeClaude';
import { makeGlafkaTicket } from '../../support/ticket';
import { glafkaPlugin, withPlugin } from '../../support/plugins';

let project: string;
let root: string;
let settings: Settings;

const app = () =>
  createApp({
    store: withPlugin(createStore(root), glafkaPlugin(FAKE_GLAFKA)),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    isLeader: () => true,
    now: () => '2026-10-17T10:00:00Z',
  });

const main = () => ({ project, thread: PROJECT_THREAD });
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

describe('picking the workflow tool when you add a project', { timeout: 20_000 }, () => {
  it('says which tool the repo uses, and waits for your pick before anything else', async () => {
    mkdirSync(path.join(project, '.glafka'));
    const a = app();
    await a.addProject(project);
    expect(cards(a).at(-1)?.text).toContain('This repo uses glafka.');
    expect(buttons(a)).toEqual(['Use glafka', 'Pick another']);
    expect(tickets(a)).toBeNull();
    expect(hasTrustOrSetup(a)).toBe(false);
    await a.useTool(project, 'glafka');
    expect(a.store.projects.get(project)).toMatchObject({ tool: 'glafka', docsDir: 'docs/glafka' });
    expect(tickets(a)?.id).toBe('2026-10-13-add-csv-export');
  });

  it('asks which tool when none is set up, and offers None', async () => {
    const a = app();
    await a.addProject(project);
    expect(cards(a).at(-1)?.text).toContain('Which workflow tool');
    expect(buttons(a)).toEqual(['glafka', 'None']);
    await a.pickTool(project);
    expect(buttons(a)).toEqual(['glafka', 'None']);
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

  it('keeps the tool of a project added before, with no card', async () => {
    mkdirSync(path.join(project, '.glafka'));
    writeFileSync(path.join(root, 'projects.json'), JSON.stringify([{ path: project, name: 'p' }]));
    const a = app();
    a.load();
    await a.refresh(project);
    expect(cards(a)).toEqual([]);
    expect(a.store.projects.get(project)?.tool).toBe('glafka');
    expect(tickets(a)?.id).toBe('2026-10-13-add-csv-export');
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
    expect(card?.text).toContain('Which workflow tool');
    expect(cards(b).length).toBe(2);
  });
});
