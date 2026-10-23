import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type Settings } from '@/app';
import { cardLine, epicThread } from '@/shared';
import { createStore } from '@/store';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';

let project: string;
let fake: ReturnType<typeof fakePlugin>;
let claude: ReturnType<typeof fakeClaude>;
const settings: Settings = {
  plugins: [],
  platform: 'claude',
  agent: 'claude',
  claudePath: FAKE_CLAUDE,
  agentCommand: '',
  permissionMode: 'acceptEdits',
  allowedTools: [],
  autoAdvance: false,
};
const app = () =>
  createApp({
    store: withPlugin(
      createStore(mkdtempSync(path.join(tmpdir(), 'elaia-brain-store-'))),
      fake.plugin,
    ),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    isLeader: () => true,
    now: () => '2026-10-23T10:00:00Z',
  });
type A = ReturnType<typeof app>;
const chat = () => ({ project, thread: epicThread('log') });
const lines = (a: A) => a.store.threads.read(chat());
const openCard = (a: A) => {
  const all = lines(a);
  return all[cardLine(all).open];
};
const prompts = () => claude.calls().map((c) => c.stdin);

async function newEpic(): Promise<A> {
  const file = path.join(project, 'docs', 'elaia', 'epics', 'log', 'epic.json');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(
    file,
    JSON.stringify({ title: 'Change log', goal: 'A daily change log', tickets: [] }),
  );
  const a = app();
  await a.addProject(project);
  await a.useTool(project, 'faketool');
  await a.refresh(project);
  await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
  // The brainstorm turn has ended: its answer is in the chat.
  await vi.waitFor(() => expect(lines(a).some((e) => e.kind === 'agent')).toBe(true));
  return a;
}

// Every turn so far has answered (n agent lines): nothing runs on into the next test.
const settled = (a: A, n: number) =>
  vi.waitFor(() =>
    expect(lines(a).filter((e) => e.kind === 'agent').length).toBeGreaterThanOrEqual(n),
  );

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-brain-project-')));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  claude = fakeClaude('turn');
});

describe('a new epic chat brainstorms first; tickets only on your Cut', { timeout: 20_000 }, () => {
  it('starts by brainstorming, with no line in your name, and a Cut the tickets card', async () => {
    const a = await newEpic();
    expect(prompts()[0]).toMatch(/brainstorm/i);
    expect(prompts()[0]).not.toMatch(/Work out the tickets/);
    await vi.waitFor(() =>
      expect(openCard(a)?.actions?.map((x) => x.label)).toEqual(['Cut the tickets']),
    );
    expect(lines(a).filter((e) => e.kind === 'you')).toEqual([]);
  });

  it('Cut the tickets sends the cut, and shows your press', async () => {
    const a = await newEpic();
    await vi.waitFor(() => expect(openCard(a)).toBeDefined());
    const card = openCard(a)!;
    await a.press(chat(), card, card.actions![0]!);
    await vi.waitFor(() => expect(prompts().at(-1)).toMatch(/Work out the tickets/));
    await settled(a, 2);
    expect(
      lines(a)
        .filter((e) => e.kind === 'you')
        .map((e) => e.text),
    ).toEqual(['Cut the tickets']);
  });

  it('your words never cut by a guess: only the exact name presses it', async () => {
    const a = await newEpic();
    await vi.waitFor(() => expect(openCard(a)).toBeDefined());
    await a.send(chat(), 'sounds good, what about phones?');
    await settled(a, 2);
    expect(prompts().some((p) => /Work out the tickets/.test(p))).toBe(false);
    expect(prompts().every((p) => !p.includes('Its buttons:'))).toBe(true);
    await a.send(chat(), 'cut the tickets');
    await vi.waitFor(() => expect(prompts().at(-1)).toMatch(/Work out the tickets/));
    await settled(a, 3);
  });
});
