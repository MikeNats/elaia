import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App, type Settings } from '@/app';
import { TRUSTED } from '@/app/trustCard';
import { cardLine, PROJECT_THREAD } from '@/shared';
import { createStore } from '@/store';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';

let project: string;
let settings: Settings;
let fake: ReturnType<typeof fakePlugin>;
let claude: ReturnType<typeof fakeClaude>;

const app = () =>
  createApp({
    store: withPlugin(
      createStore(mkdtempSync(path.join(tmpdir(), 'elaia-words-store-'))),
      fake.plugin,
    ),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    isLeader: () => true,
    now: () => '2026-10-20T10:00:00Z',
  });
const main = () => ({ project, thread: PROJECT_THREAD });
// Your lines after "Use Fake tool".
const yours = (a: App) =>
  a.store.threads
    .read(main())
    .filter((e) => e.kind === 'you')
    .map((e) => e.text)
    .slice(1);
const answered = () =>
  fake
    .calls()
    .filter((c) => c.tool === 'setup-answer')
    .map((c) => c.args.choice);
const cardOpen = (a: App) => cardLine(a.store.threads.read(main())).open >= 0;
// An agent command that reads the prompt and answers with this button number.
const answers = (n: number) => `cat > /dev/null; echo ${n}`;

// A setup card with two buttons: Keep (1) and Change (2).
async function setupCard(): Promise<App> {
  const choices = [
    { id: 'keep', label: 'Keep' },
    { id: 'change', label: 'Change it' },
  ];
  fake.answer('setup-next', {
    said: [],
    step: { kind: 'ask', id: 'guardrails', text: 'Guardrails?', choices },
  });
  fake.answer('setup-answer', { said: [], step: { kind: 'done' } });
  const a = app();
  await a.addProject(project);
  await a.useTool(project, 'faketool');
  expect(cardOpen(a)).toBe(true);
  return a;
}

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-words-project-')));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  claude = fakeClaude('turn');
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

describe('your words answer the open card', { timeout: 20_000 }, () => {
  it("a button's own name presses it, with no agent asked", async () => {
    const a = await setupCard();
    await a.send(main(), 'keep!');
    expect(answered()).toEqual(['keep']);
    expect(claude.calls()).toHaveLength(0);
    expect(yours(a)).toEqual(['Keep']);
  });

  it('other words: they show, and the agent says which button they mean', async () => {
    settings = { ...settings, agent: 'command', agentCommand: answers(2) };
    const a = await setupCard();
    await a.send(main(), 'zero guardrails please');
    expect(answered()).toEqual(['change']);
    expect(yours(a)).toEqual(['zero guardrails please', 'Change it']);
  });

  it('the agent asked is Claude: a small model, no tools, the card and buttons in the prompt', async () => {
    claude = fakeClaude('pick');
    const a = await setupCard();
    await a.send(main(), 'change them');
    expect(answered()).toEqual(['change']);
    const [ask] = claude.calls();
    expect(ask?.args).toEqual(expect.arrayContaining(['--model', 'haiku', '--tools', '']));
    expect(ask?.stdin).toContain('Guardrails?');
    expect(ask?.stdin).toContain('2. Change it');
  });

  it('no button fits: a plain message, shown once, and the card stays', async () => {
    settings = { ...settings, agent: 'command', agentCommand: answers(0) };
    const a = await setupCard();
    await a.send(main(), 'what are guardrails?');
    expect(answered()).toEqual([]);
    expect(yours(a)).toEqual(['what are guardrails?']);
    // The plain turn ran: the command agent's answer is in the chat.
    expect(a.store.threads.read(main()).some((e) => e.kind === 'agent')).toBe(true);
    expect(cardOpen(a)).toBe(true);
  });

  it('a card your message answers itself (reply buttons): no agent is asked about it', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    a.store.threads.append(main(), [
      {
        at: '2026-10-20T09:00:00Z',
        kind: 'approval',
        text: 'Go on?',
        shown: true,
        source: 'tool',
        actions: [{ kind: 'reply', label: 'Yes', value: 'yes' }],
      },
    ]);
    await a.send(main(), 'sure');
    expect(claude.calls().map((c) => c.args)).not.toContainEqual(expect.arrayContaining(['haiku']));
  });

  it('a Trust card: no agent guesses, only the word Trust presses it', async () => {
    writeFileSync(path.join(project, '.mcp.json'), '{"mcpServers":{"db":{"command":"npx db"}}}');
    settings = { ...settings, agent: 'command', agentCommand: answers(1) };
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    const said = () => a.store.threads.read(main()).map((e) => e.text);
    await a.send(main(), 'yes go on');
    expect(said()).not.toContain(TRUSTED);
    await a.send(main(), 'Trust');
    expect(said()).toContain(TRUSTED);
  });
});
