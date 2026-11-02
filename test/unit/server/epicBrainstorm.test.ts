import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '@/server/app';
import type { Settings } from '@/server/store/inMemory';
import { epicChat, MAIN_CHAT, type ToClient } from '@/shared';
import { createStore } from '@/server/store/saved';
import { buttonLabels } from '../../support/buttons';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';

let project: string;
let fake: ReturnType<typeof fakePlugin>;
let claude: ReturnType<typeof fakeClaude>;
let posted: ToClient[];
const settings: Settings = {
  plugins: [],
  claudePath: FAKE_CLAUDE,
  allowedTools: [],
};
const app = () => {
  const mine = posted;
  return createApp({
    store: withPlugin(
      createStore(mkdtempSync(path.join(tmpdir(), 'elaia-brain-store-'))),
      fake.plugin,
    ),
    settings: () => settings,
    post: (m) => void mine.push(m),
    notify: () => undefined,
    now: () => '2026-10-23T10:00:00Z',
  });
};
type A = ReturnType<typeof app>;
const chat = () => ({ project, thread: epicChat('log') });
const lines = (a: A) => a.store.threads.read(chat());
const prompts = () => claude.calls().map((c) => c.text ?? '');

async function newEpic(): Promise<A> {
  const file = path.join(project, 'docs', 'elaia', 'epics', 'log', 'epic.json');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(
    file,
    JSON.stringify({ title: 'Change log', goal: 'A daily change log', tickets: [] }),
  );
  const a = app();
  await a.addProject(project);
  await a.refresh(project);
  await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
  // The brainstorm turn has ended: its answer is in the chat.
  await vi.waitFor(() => expect(buttonLabels(posted, chat())).toEqual(['Cut the tickets']));
  return a;
}

// Every turn so far has answered (n agent lines): nothing runs on into the next test.
const settled = (a: A, n: number) =>
  vi.waitFor(() =>
    expect(lines(a).filter((e) => e.kind === 'agent').length).toBeGreaterThanOrEqual(n),
  );

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-brain-project-')));
  posted = [];
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  claude = fakeClaude('turn');
});

describe('a new epic chat brainstorms first; tickets only on your Cut', { timeout: 20_000 }, () => {
  it('starts by brainstorming, with no line in your name, and Cut the tickets on the right', async () => {
    const a = await newEpic();
    expect(prompts()[0]).toMatch(/brainstorm/i);
    expect(prompts()[0]).not.toMatch(/Work out the tickets/);
    expect(lines(a).filter((e) => e.kind === 'you')).toEqual([]);
    // A button is not a chat line: the chat holds only what the agent said.
    expect(lines(a).map((e) => e.kind)).not.toContain('approval');
  });

  it('Cut the tickets sends the cut, and shows your press', async () => {
    const a = await newEpic();
    await a.cutTickets(project, 'log');
    await vi.waitFor(() => expect(prompts().at(-1)).toMatch(/Work out the tickets/));
    await settled(a, 2);
    expect(
      lines(a)
        .filter((e) => e.kind === 'you')
        .map((e) => e.text),
    ).toEqual(['Cut the tickets']);
  });

  it('a second press while the chat answers cuts once', async () => {
    const a = await newEpic();
    const release = claude.hold();
    const cut = a.cutTickets(project, 'log');
    await a.cutTickets(project, 'log');
    release();
    await cut;
    expect(prompts().filter((p) => /Work out the tickets/.test(p))).toHaveLength(1);
    expect(lines(a).filter((e) => e.text === 'Cut the tickets')).toHaveLength(1);
  });

  it('your words never cut: even the button name is only a message for the chat', async () => {
    const a = await newEpic();
    await a.send(chat(), 'sounds good, what about phones?');
    await settled(a, 2);
    await a.send(chat(), 'cut the tickets');
    await settled(a, 3);
    expect(prompts().some((p) => /Work out the tickets/.test(p))).toBe(false);
    expect(buttonLabels(posted, chat())).toEqual(['Cut the tickets']);
  });

  it('the brainstorm starts once, even when its turn left no line in the chat', async () => {
    const a = await newEpic();
    const created = () =>
      a.store.threads
        .read({ project, thread: MAIN_CHAT })
        .filter((e) => e.text.startsWith('Created the epic'));
    await a.refresh(project);
    await a.refresh(project);
    expect(created()).toHaveLength(1);
    expect(prompts().filter((p) => /brainstorm/i.test(p))).toHaveLength(1);
  });

  it('tickets written with no brainstorm: the main chat says so once, and Approve shows', async () => {
    const file = path.join(project, 'docs', 'elaia', 'epics', 'cut', 'epic.json');
    mkdirSync(path.dirname(file), { recursive: true });
    const tickets = [{ key: 'a', title: 'A', brief: 'do a' }];
    writeFileSync(file, JSON.stringify({ title: 'Cut', goal: 'g', tickets }));
    const a = app();
    await a.addProject(project);
    await a.refresh(project);
    const said = a.store.threads
      .read({ project, thread: MAIN_CHAT })
      .filter((e) => e.text.startsWith('Epic "Cut" is ready'));
    expect(said).toHaveLength(1);
    expect(said[0]?.actions?.[0]?.label).toBe('Open epic chat');
    expect(buttonLabels(posted, { project, thread: epicChat('cut') })).toEqual([
      'Approve whole epic',
      'Approve tickets',
    ]);
    expect(a.store.threads.read({ project, thread: epicChat('cut') })).toEqual([]);
  });
});
