import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type Settings } from '@/app';
import { cardKey, cardLine, PROJECT_THREAD, type ThreadEntry } from '@/shared';
import { createStore } from '@/store';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

let project: string;
let root: string;
let settings: Settings;
let fake: ReturnType<typeof fakePlugin>;
const AT = '2026-10-18T10:00:00Z';

const app = () =>
  createApp({
    store: withPlugin(createStore(root), fake.plugin),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    isLeader: () => true,
    now: () => AT,
  });
type A = ReturnType<typeof app>;
const main = () => ({ project, thread: PROJECT_THREAD });
const kept = (a: A) => a.store.threads.read(main());
// The cards still in line in the main chat, the open one first.
const inLine = (a: A) => {
  const { open, waiting } = cardLine(kept(a));
  return open < 0 ? [] : [open, ...waiting].map((i) => kept(a)[i]!);
};
const kinds = (e: ThreadEntry | undefined) => e?.actions?.map((x) => x.kind) ?? [];
const card = (text: string, kind: 'setup' | 'trust'): ThreadEntry => ({
  at: AT,
  kind: 'approval',
  text,
  shown: true,
  source: 'tool',
  actions: [{ kind, label: kind, value: project }],
});

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-onecard-project-')));
  root = mkdtempSync(path.join(tmpdir(), 'elaia-onecard-store-'));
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

describe('one card at a time', { timeout: 20_000 }, () => {
  it('a tool not known here: old Set up and Trust cards close, only the tool card is left', async () => {
    writeFileSync(
      path.join(root, 'projects.json'),
      JSON.stringify([{ path: project, name: 'p', tool: 'gone', docsDir: 'docs', ask: false }]),
    );
    const a = app();
    a.store.threads.append(main(), [card('Set up p', 'setup'), card('Trust p?', 'trust')]);
    a.load();
    await a.refresh(project);
    const line = inLine(a);
    expect(line).toHaveLength(1);
    expect(kinds(line[0])).toContain('use-tool');
  });

  it('a new project: Trust waits for the tool card, then comes alone', async () => {
    writeFileSync(path.join(project, '.mcp.json'), '{"mcpServers":{"db":{"command":"npx db"}}}');
    const a = app();
    await a.addProject(project);
    expect(inLine(a).map(kinds)).toEqual([['use-tool', 'pick-tool']]);
    await a.useTool(project, 'faketool');
    expect(inLine(a).map(kinds)).toEqual([['trust', 'not-trust']]);
  });

  it('pressing a button closes its card, and what waited behind it shows', async () => {
    const a = app();
    a.store.threads.append(main(), [card('Trust p?', 'trust'), card('Set up p', 'setup')]);
    a.cardDone(main(), cardKey(inLine(a)[0]!));
    expect(inLine(a).map((e) => e.text)).toEqual(['Set up p']);
  });

  it('old chats: once, a card with your line after it counts as answered', async () => {
    const a = app();
    await a.addProject(project);
    const you = (text: string): ThreadEntry => ({
      ...card(text, 'setup'),
      kind: 'you',
      actions: [],
    });
    a.store.threads.append(main(), [
      card('Old trust', 'trust'),
      you('Trust'),
      card('Open', 'setup'),
    ]);
    a.load();
    expect(inLine(a).map((e) => e.text)).toContain('Open');
    expect(inLine(a).map((e) => e.text)).not.toContain('Old trust');
    // Only once: after that, typing never closes a card.
    a.store.threads.append(main(), [you('what is this?')]);
    a.load();
    expect(inLine(a).map((e) => e.text)).toContain('Open');
  });

  it("the tool's setup card waits for Trust, then comes alone", async () => {
    writeFileSync(path.join(project, '.mcp.json'), '{"mcpServers":{"db":{"command":"npx db"}}}');
    const choices = [{ id: 'yes', label: 'Set up' }];
    fake.answer('setup-next', {
      said: [],
      step: { kind: 'ask', id: 'start', text: 'Set up?', choices },
    });
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    expect(inLine(a).map(kinds)).toEqual([['trust', 'not-trust']]);
    const hash = inLine(a)[0]?.actions?.find((x) => x.kind === 'trust')?.value ?? '';
    await a.trust(project, hash);
    expect(inLine(a).map((e) => e.text)).toEqual(['Set up?']);
  });

  it("a Build that starts closes its plan card, even when the bar's Build was pressed", async () => {
    fakeClaude('turn');
    fake.answer('tickets', [makeTicket({ started: false })]);
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    const T = makeTicket().id;
    const chat = { project, thread: T };
    a.store.threads.append(chat, [
      {
        ...card('Plan ready', 'setup'),
        actions: [{ kind: 'start', label: 'Build', value: T }],
      },
    ]);
    // Once its worktree is made, the tool lists it as started.
    fake.answer('tickets', [makeTicket({ started: true })]);
    await a.startTicket(chat, T);
    const all = a.store.threads.read(chat);
    const { open, waiting } = cardLine(all);
    expect([open, ...waiting].map((i) => all[i]?.text)).not.toContain('Plan ready');
  });

  it('the agent answers past an open card: the card comes again under the answer', async () => {
    fakeClaude('turn');
    fake.answer('tickets', [makeTicket({ started: false })]);
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    const T = makeTicket().id;
    const chat = { project, thread: T };
    const start = { kind: 'start' as const, label: 'Build', value: T };
    a.store.threads.append(chat, [{ ...card('Plan ready', 'setup'), actions: [start] }]);
    await a.send(chat, 'one more change to the plan');
    const all = a.store.threads.read(chat);
    const { open, dropped } = cardLine(all);
    const lastAgent = all.findLastIndex((e) => e.kind === 'agent');
    expect(lastAgent).toBeGreaterThan(-1);
    expect(open).toBeGreaterThan(lastAgent);
    expect(all[open]?.text).toBe('Plan ready');
    expect(dropped).toHaveLength(1);
  });

  it("the agent's own question comes first; the older card waits behind it", async () => {
    const a = app();
    const question: ThreadEntry = {
      at: AT,
      kind: 'question',
      text: 'Which one?',
      shown: true,
      source: 'chat',
      actions: [{ kind: 'reply', label: 'A', value: 'A' }],
    };
    a.store.threads.append(main(), [card('Set up p', 'setup'), question]);
    a.bringCardUp(main());
    expect(inLine(a).map((e) => e.text)).toEqual(['Which one?', 'Set up p']);
  });

  it('no answer after the card: it stays as it is', async () => {
    const a = app();
    a.store.threads.append(main(), [card('Trust p?', 'trust')]);
    const before = cardLine(kept(a)).open;
    a.bringCardUp(main());
    expect(cardLine(kept(a)).open).toBe(before);
    expect(cardLine(kept(a)).dropped).toEqual([]);
  });

  it('a setup answer shows the label you pressed, after its card closed', async () => {
    const choices = [{ id: 'keep', label: 'Keep' }];
    fake.answer('setup-next', {
      said: [],
      step: { kind: 'ask', id: 'workspace', text: 'Found it', choices },
    });
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    a.cardDone(main(), cardKey(inLine(a)[0]!));
    await a.setupStep(project, 'workspace', 'keep');
    expect(
      kept(a)
        .filter((e) => e.kind === 'you')
        .at(-1)?.text,
    ).toBe('Keep');
  });
});
