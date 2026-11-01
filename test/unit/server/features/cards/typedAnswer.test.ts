import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/server/app';
import { cardLine, MAIN_CHAT, type ChatLine, type ChatRef, type Ticket } from '@/shared';
import { createStore } from '@/server/store/saved';
import { FAKE_CLAUDE, fakeClaude } from '../../../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../../../support/fakePlugin';
import { makeTicket } from '../../../../support/ticket';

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
const main = (): ChatRef => ({ project, thread: MAIN_CHAT });
const ticketChat = (): ChatRef => ({ project, thread: makeTicket().id });
// Your lines in a chat. In the main chat the first one is "Use Fake tool".
const yours = (a: App, ref: ChatRef = main()) => {
  const all = a.store.threads
    .read(ref)
    .filter((e) => e.kind === 'you')
    .map((e) => e.text);
  return ref.thread === MAIN_CHAT ? all.slice(1) : all;
};
const openCard = (a: App, ref: ChatRef): ChatLine | null => {
  const all = a.store.threads.read(ref);
  return all[cardLine(all).open] ?? null;
};
const tools = () => fake.calls().map((c) => c.tool);
// No small model runs: every Claude call is a chat turn, never Haiku with no tools.
const noPicker = () =>
  expect(claude.calls().map((c) => c.args)).not.toContainEqual(expect.arrayContaining(['haiku']));

async function ready(tickets: Ticket[] = []): Promise<App> {
  fake.answer('tickets', tickets);
  const a = app();
  await a.addProject(project);
  return a;
}

// A planned ticket with its plan written: cardFor gives its chat the plan card (Build first).
async function planCard(): Promise<App> {
  const file = path.join(project, 'docs', 'faketool', makeTicket().id, 'plan.md');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, '**Goal:** csv export\n## Task 1\n');
  const a = await ready([makeTicket({ started: false, stage: 'planned' })]);
  expect(openCard(a, ticketChat())?.card).toMatch(/^plan:/);
  return a;
}

// A ready ticket: cardFor gives its chat the Done card, with Create the PR.
async function readyCard(): Promise<App> {
  const a = await ready([makeTicket({ stage: 'ready' })]);
  expect(openCard(a, ticketChat())?.card).toBe('done');
  return a;
}

// A ticket with its PR open: its chat has the Close ticket card.
async function prOpenCard(): Promise<App> {
  const a = await ready([
    makeTicket({ stage: 'ready', prUrl: 'https://github.com/x/shop/pull/47' }),
  ]);
  expect(openCard(a, ticketChat())?.card).toBe('pr-open');
  return a;
}

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-words-project-')));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  claude = fakeClaude('turn');
  settings = {
    plugins: [],
    claudePath: FAKE_CLAUDE,
    allowedTools: [],
  };
});

describe('your words on an open card', { timeout: 20_000 }, () => {
  it("a button's own name presses it, with no agent asked", async () => {
    const a = await prOpenCard();
    await a.send(ticketChat(), 'close ticket!');
    expect(tools()).toContain('close');
    expect(claude.calls()).toHaveLength(0);
    expect(yours(a, ticketChat())).toEqual(['Close ticket']);
  });

  it('other words are a message for the chat: shown once, one turn, the card stays', async () => {
    const a = await readyCard();
    await a.send(ticketChat(), 'not this one please');
    expect(tools()).not.toContain('push-prompt');
    expect(yours(a, ticketChat())).toEqual(['not this one please']);
    expect(claude.calls()).toHaveLength(1);
    expect(claude.calls()[0]?.text).toContain('not this one please');
    noPicker();
    expect(openCard(a, ticketChat())).not.toBeNull();
  });

  it.each(['yes', 'ok', 'go', 'ναι', 'Yes!', 'OK.'])(
    '"%s" with the Ready card open: no PR, the words go to the chat',
    async (word) => {
      const a = await readyCard();
      await a.send(ticketChat(), word);
      expect(tools()).not.toContain('push-prompt');
      expect(claude.calls()).toHaveLength(1);
      expect(claude.calls()[0]?.text).toContain(word);
      noPicker();
      expect(openCard(a, ticketChat())?.card).toBe('done');
    },
  );

  it('"y" with the Ready card open (no Yes button): no PR, the line goes to the chat', async () => {
    const a = await readyCard();
    await a.send(ticketChat(), 'y');
    expect(tools()).not.toContain('push-prompt');
    expect(yours(a, ticketChat())).toEqual(['y']);
    expect(claude.calls()).toHaveLength(1);
    noPicker();
    expect(openCard(a, ticketChat())?.card).toBe('done');
  });

  it.each(['?', '👍', '...'])(
    '"%s" alone has no name: it presses nothing, even a one-button card',
    async (signs) => {
      const a = await readyCard();
      await a.send(ticketChat(), signs);
      expect(tools()).not.toContain('push-prompt');
      expect(claude.calls()).toHaveLength(1);
    },
  );

  it('"yes" with the plan card open builds nothing; "Build" does', async () => {
    const a = await planCard();
    await a.send(ticketChat(), 'yes');
    expect(tools()).not.toContain('start-work');
    expect(tools()).not.toContain('build-prompt');
    expect(claude.calls()).toHaveLength(1);
    expect(openCard(a, ticketChat())?.actions?.[0]?.label).toBe('Build');
    await a.send(ticketChat(), 'Build');
    expect(tools()).toContain('start-work');
  });

  it('"ok" with the Ready card open opens no PR; its name does', async () => {
    const a = await readyCard();
    await a.send(ticketChat(), 'ok');
    expect(tools()).not.toContain('push-prompt');
    expect(claude.calls()).toHaveLength(1);
    noPicker();
    await a.send(ticketChat(), 'create the PR');
    expect(tools()).toContain('push-prompt');
  });

  it('a line typed while the chat is busy waits, shows once, and presses nothing', async () => {
    const a = await readyCard();
    const release = claude.hold();
    const first = a.send(ticketChat(), 'why did it stop?');
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    await a.send(ticketChat(), 'ok');
    expect(yours(a, ticketChat())).toEqual(['why did it stop?', 'ok']);
    release();
    await first;
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(2));
    expect(claude.calls()[1]?.text).toContain('ok');
    expect(tools()).not.toContain('push-prompt');
  });

  it('a card your message answers itself (reply buttons): your words go to the agent', async () => {
    const a = await ready();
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
    expect(claude.calls()).toHaveLength(1);
    noPicker();
  });

  it('push typed alone with the Ready card open: that step runs', async () => {
    const a = await readyCard();
    await a.send(ticketChat(), 'push');
    expect(tools()).toContain('push-prompt');
  });

  it('close typed alone with the PR-open card open: that step runs', async () => {
    const a = await prOpenCard();
    await a.send(ticketChat(), 'close');
    expect(tools()).toContain('close');
  });
});
