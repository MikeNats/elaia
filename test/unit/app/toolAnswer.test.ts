import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App, type Settings } from '@/app';
import { cardLine, ToHostSchema } from '@/shared';
import { createStore } from '@/store';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

let project: string;
let settings: Settings;
let fake: ReturnType<typeof fakePlugin>;
let claude: ReturnType<typeof fakeClaude>;
const T = makeTicket().id;
const ASK = {
  id: 'rounds',
  text: 'Review: 3 rounds, 2 problems left.',
  choices: [
    { id: 'more', label: 'Try 3 more rounds' },
    { id: 'show', label: 'Show me the problems' },
  ],
};

const app = () =>
  createApp({
    store: withPlugin(
      createStore(mkdtempSync(path.join(tmpdir(), 'elaia-answer-store-'))),
      fake.plugin,
    ),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    isLeader: () => true,
    now: () => '2026-10-20T10:00:00Z',
  });
const chat = () => ({ project, thread: T });
const shown = (a: App) =>
  a.store.threads
    .read(chat())
    .filter((e) => e.shown)
    .map((e) => `${e.kind}: ${e.text}`);
const answers = () => fake.calls().filter((c) => c.tool === 'answer');

async function asking(): Promise<App> {
  fake.answer('tickets', [makeTicket({ waitsForYou: 'max rounds', asks: ASK })]);
  const a = app();
  await a.addProject(project);
  await a.useTool(project, 'faketool');
  expect(cardLine(a.store.threads.read(chat())).open).toBeGreaterThanOrEqual(0);
  return a;
}

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-answer-project-')));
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

describe("answering the tool's question", { timeout: 20_000 }, () => {
  it('your pick goes to the tool; your label and its words show; the card closes', async () => {
    const a = await asking();
    fake.answer('answer', { said: ['3 more review rounds allowed.'], prompt: null });
    fake.answer('tickets', [makeTicket({ stage: 'building' })]);
    await a.answerTool(chat(), 'rounds', 'more');
    expect(answers()[0]?.args).toEqual({ id: T, ask: 'rounds', choice: 'more' });
    expect(shown(a).slice(-2)).toEqual([
      'you: Try 3 more rounds',
      'progress: 3 more review rounds allowed.',
    ]);
    expect(cardLine(a.store.threads.read(chat())).open).toBe(-1);
    expect(claude.calls()).toHaveLength(0);
  });

  it('a prompt from the tool runs one agent turn in the ticket chat', async () => {
    const a = await asking();
    fake.answer('answer', { said: [], prompt: 'Show the review problems in plain words.' });
    await a.answerTool(chat(), 'rounds', 'show');
    expect(claude.calls()).toHaveLength(1);
    expect(claude.calls()[0]?.stdin).toContain('Show the review problems in plain words.');
  });

  it('a tool that fails: the chat says why', async () => {
    const a = await asking();
    fake.fail('answer', 'the next step failed');
    await a.answerTool(chat(), 'rounds', 'more');
    expect(shown(a).at(-1)).toMatch(/^error: .*the next step failed/);
  });

  it('the panel message for a press is valid', () => {
    const msg = { type: 'tool-answer', project, thread: T, ask: 'rounds', choice: 'more' };
    expect(ToHostSchema.safeParse(msg).success).toBe(true);
  });

  it('typed words pick the answer too', async () => {
    settings = { ...settings, agent: 'command', agentCommand: 'cat > /dev/null; echo 2' };
    const a = await asking();
    fake.answer('answer', { said: [], prompt: null });
    await a.send(chat(), 'what are they?');
    expect(answers()[0]?.args).toMatchObject({ ask: 'rounds', choice: 'show' });
  });
});
