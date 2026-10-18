import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App, type Settings } from '@/app';
import { createStore } from '@/store';
import { PROJECT_THREAD } from '@/shared';
import { FAKE_CLAUDE } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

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
    autoAdvance: false,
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
    expect(cards(a).at(-1)?.text).toContain('Which workflow tool');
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

  it('keeps the tool of a project added before, with no card', async () => {
    fake.answer('detect', { installed: true });
    writeFileSync(path.join(root, 'projects.json'), JSON.stringify([{ path: project, name: 'p' }]));
    const a = app();
    a.load();
    await a.refresh(project);
    expect(cards(a)).toEqual([]);
    expect(a.store.projects.get(project)?.tool).toBe('faketool');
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
