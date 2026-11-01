import { mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/server/app';
import { cardLine } from '@/shared';
import { createStore } from '@/server/store/saved';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

let project: string;
let settings: Settings;
let fake: ReturnType<typeof fakePlugin>;
const T = makeTicket().id;

const app = () =>
  createApp({
    store: withPlugin(
      createStore(mkdtempSync(path.join(tmpdir(), 'elaia-next-store-'))),
      fake.plugin,
    ),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    now: () => '2026-10-19T10:00:00Z',
  });
const chat = () => ({ project, thread: T });
// The cards still in line in the ticket's chat, the open one first.
const inLine = (a: App) => {
  const kept = a.store.threads.read(chat());
  const { open, waiting } = cardLine(kept);
  return open < 0 ? [] : [open, ...waiting].map((i) => kept[i]!);
};
const labels = (a: App) => inLine(a).map((e) => (e.actions ?? []).map((x) => x.label));

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-next-project-')));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  settings = {
    plugins: [],
    claudePath: FAKE_CLAUDE,
    allowedTools: [],
  };
});

describe("a ticket's own cards", { timeout: 20_000 }, () => {
  it('no card while a turn runs, even before its agent starts; it comes once the turn ended', async () => {
    const claude = fakeClaude('turn');
    fake.answer('tickets', [makeTicket({ stage: 'building', summary: 'coded', working: true })]);
    const a = app();
    await a.addProject(project);
    fake.answer('tickets', [makeTicket({ stage: 'building', summary: 'coded', working: false })]);
    // Asking the tool for the chat's rules takes a while: the turn began, no agent runs yet.
    fake.slow('ticket-rules', 400);
    const turn = a.send(chat(), 'hello');
    fake.answer('tickets', [makeTicket({ stage: 'ready' })]);
    await a.refresh(project);
    expect(claude.calls()).toEqual([]);
    expect(inLine(a)).toEqual([]);
    await turn;
    expect(labels(a)).toEqual([['Create the PR']]);
  });

  it('pushed another way: the old Ready card goes, and the Pushed card comes', async () => {
    fake.answer('tickets', [makeTicket({ stage: 'building', summary: 'coded', working: true })]);
    const a = app();
    await a.addProject(project);
    expect(inLine(a)).toEqual([]);
    fake.answer('tickets', [makeTicket({ stage: 'ready' })]);
    await a.refresh(project);
    expect(labels(a)).toEqual([['Create the PR']]);
    fake.answer('tickets', [makeTicket({ stage: 'pushed' })]);
    await a.refresh(project);
    expect(labels(a)).toEqual([['Merge it', 'Close ticket']]);
    await a.refresh(project);
    expect(inLine(a)).toHaveLength(1);
  });

  // A stop puts no card in line: its chat wakes up once and says why, in its own words.
  it('a stop puts no card in line, and wakes the chat to say why', async () => {
    const claude = fakeClaude('turn');
    fake.answer('tickets', [makeTicket({ stage: 'building', summary: 'coded', working: true })]);
    const a = app();
    await a.addProject(project);
    fake.answer('tickets', [makeTicket({ waitsForYou: 'e2e could not run' })]);
    await a.refresh(project);
    expect(inLine(a)).toEqual([]);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    const asked = claude.calls()[0]!;
    expect(asked.text ?? asked.stdin).toContain('e2e could not run');
    expect(inLine(a)).toEqual([]);
  });

  it('a push you stopped: the Done card comes back, so you can press it again', async () => {
    const claude = fakeClaude('turn');
    const release = claude.hold();
    fake.answer('tickets', [makeTicket({ stage: 'ready' })]);
    fake.answer('push-prompt', '/tool:push T');
    const a = app();
    await a.addProject(project);
    expect(labels(a)).toEqual([['Create the PR']]);
    const pushing = a.press(chat(), inLine(a)[0]!, inLine(a)[0]!.actions![0]!);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    expect(inLine(a)).toEqual([]);
    a.stop(chat());
    await pushing;
    release();
    expect(labels(a)).toEqual([['Create the PR']]);
  });

  it('a fresh chat whose first message is a skill command gets the thread with the message', async () => {
    const claude = fakeClaude('turn');
    fake.answer('tickets', [makeTicket({ stage: 'ready' })]);
    fake.answer('push-prompt', '/tool:push T');
    const a = app();
    await a.addProject(project);
    await a.press(chat(), inLine(a)[0]!, inLine(a)[0]!.actions![0]!);
    const args = claude.calls()[0]!.args;
    // The system prompt is rendered fresh each turn: a thread there would be gone next turn.
    expect(args[args.indexOf('--append-system-prompt') + 1]).not.toMatch(/You are continuing/);
    expect(readFileSync(a.store.live.file(chat()), 'utf8')).toMatch(/You are continuing ticket/);
  });

  it('a long thread still fits in what Claude reads in full from a hook (10,000 characters)', async () => {
    const claude = fakeClaude('turn');
    fake.answer('tickets', [makeTicket({ stage: 'ready' })]);
    fake.answer('push-prompt', '/tool:push T');
    const a = app();
    await a.addProject(project);
    const long = (n: number) => `${n} ${'word '.repeat(300)}`;
    a.store.threads.append(
      chat(),
      Array.from({ length: 20 }, (_, n) => ({
        at: 'x',
        kind: 'agent' as const,
        text: long(n),
        shown: true,
        source: 'chat' as const,
      })),
    );
    await a.press(chat(), inLine(a)[0]!, inLine(a)[0]!.actions![0]!);
    expect(claude.calls()).toHaveLength(1);
    const live = readFileSync(a.store.live.file(chat()), 'utf8');
    expect(live.length).toBeLessThan(10_000);
    expect(live.startsWith('Elaia, live:')).toBe(true);
    expect(live).toMatch(/You are continuing ticket/);
    // The newest messages are kept, the oldest go first.
    expect(live).toMatch(/\[Agent\] 19 word/);
    expect(live).not.toMatch(/\[Agent\] 0 word/);
  });

  it('a push that worked: no Done card again', async () => {
    fakeClaude('turn');
    fake.answer('tickets', [makeTicket({ stage: 'ready' })]);
    fake.answer('push-prompt', '/tool:push T');
    const a = app();
    await a.addProject(project);
    // The push moved the ticket on while the turn ran.
    fake.answer('tickets', [makeTicket({ stage: 'pushed', prUrl: 'https://x/pull/1' })]);
    await a.press(chat(), inLine(a)[0]!, inLine(a)[0]!.actions![0]!);
    expect(labels(a).flat()).not.toContain('Create the PR');
  });
});
