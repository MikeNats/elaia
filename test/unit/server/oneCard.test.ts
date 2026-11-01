import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type Settings } from '@/server/app';
import { cardKey, cardLine, MAIN_CHAT, type ChatLine } from '@/shared';
import { createStore } from '@/server/store/saved';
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
const main = () => ({ project, thread: MAIN_CHAT });
const kept = (a: A) => a.store.threads.read(main());
// The cards still in line in the main chat, the open one first.
const inLine = (a: A) => {
  const { open, waiting } = cardLine(kept(a));
  return open < 0 ? [] : [open, ...waiting].map((i) => kept(a)[i]!);
};
const card = (text: string, kind: 'close' | 'merge'): ChatLine => ({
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
    claudePath: FAKE_CLAUDE,
    allowedTools: [],
  };
});

describe('one card at a time', { timeout: 20_000 }, () => {
  it('pressing a button closes its card, and what waited behind it shows', async () => {
    const a = app();
    a.store.threads.append(main(), [card('Merge it?', 'merge'), card('Close p', 'close')]);
    a.cardDone(main(), cardKey(inLine(a)[0]!));
    expect(inLine(a).map((e) => e.text)).toEqual(['Close p']);
  });

  it("a Build that starts closes its plan card, even when the bar's Build was pressed", async () => {
    fakeClaude('turn');
    fake.answer('tickets', [makeTicket({ started: false })]);
    const a = app();
    await a.addProject(project);
    const T = makeTicket().id;
    const chat = { project, thread: T };
    a.store.threads.append(chat, [
      {
        ...card('Plan ready', 'close'),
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
    const T = makeTicket().id;
    const chat = { project, thread: T };
    const start = { kind: 'start' as const, label: 'Build', value: T };
    a.store.threads.append(chat, [{ ...card('Plan ready', 'close'), actions: [start] }]);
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
    const question: ChatLine = {
      at: AT,
      kind: 'question',
      text: 'Which one?',
      shown: true,
      source: 'chat',
      actions: [{ kind: 'reply', label: 'A', value: 'A' }],
    };
    a.store.threads.append(main(), [card('Close p', 'close'), question]);
    a.bringCardUp(main());
    expect(inLine(a).map((e) => e.text)).toEqual(['Which one?', 'Close p']);
  });

  it('no answer after the card: it stays as it is', async () => {
    const a = app();
    a.store.threads.append(main(), [card('Close p', 'close')]);
    const before = cardLine(kept(a)).open;
    a.bringCardUp(main());
    expect(cardLine(kept(a)).open).toBe(before);
    expect(cardLine(kept(a)).dropped).toEqual([]);
  });
});
