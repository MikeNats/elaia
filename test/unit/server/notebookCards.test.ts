import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/server/app';
import { EpicSchema, planHash } from '@/server/store/epics';
import {
  cardKey,
  cardLine,
  type ChatLine,
  type LineAction,
  type Ticket,
  type ToWebview,
} from '@/shared';
import { createStore } from '@/server/store/saved';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

// What a started ticket with no commits and an idle coder has left.

const T = makeTicket().id;
const PR = 'https://github.com/x/shop/pull/47';
let project: string;
let root: string;
let settings: Settings;
let fake: ReturnType<typeof fakePlugin>;
let rang: string[];
let posted: ToWebview[];

const app = () => {
  const mine = rang;
  const myPosts = posted;
  return createApp({
    store: withPlugin(createStore(root), fake.plugin),
    settings: () => settings,
    post: (m) => myPosts.push(m),
    notify: (text) => mine.push(text),
    isLeader: () => true,
    now: () => new Date().toISOString(),
  });
};
const chat = (id = T) => ({ project, thread: id });
// The cards still in line in a ticket's chat, the open one first.
const inLine = (a: App, id = T): ChatLine[] => {
  const all = a.store.threads.read(chat(id));
  const { open, waiting } = cardLine(all);
  return open < 0 ? [] : [open, ...waiting].map((i) => all[i]!);
};
const names = (a: App, id = T) => inLine(a, id).map((e) => e.card);
const made = (a: App, name: string, id = T) =>
  a.store.threads.read(chat(id)).filter((e) => e.card === name);
const shown = (a: App, id = T) =>
  a.store.threads
    .read(chat(id))
    .filter((e) => e.shown)
    .map((e) => e.text);
const says = (...tickets: Ticket[]) => fake.answer('tickets', tickets);
// The panel was told this ticket closed: its pages go back to the project chat.
const closedPosts = (id: string) =>
  posted.filter((m) => m.type === 'closed' && m.ref.thread === id);
async function ready(a: App) {
  await a.addProject(project);
  await a.useTool(project, 'faketool');
}

// The ticket's plan on disk, written at `at`.
function writePlan(text: string, at: string): void {
  const file = path.join(project, 'docs', 'faketool', T, 'plan.md');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  utimesSync(file, new Date(at), new Date(at));
}

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-notebook-project-')));
  root = mkdtempSync(path.join(tmpdir(), 'elaia-notebook-store-'));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  rang = [];
  posted = [];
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

describe('the card comes from the notebook', { timeout: 20_000 }, () => {
  it('the tool says ready with a PR open: Close ticket, never Create the PR (H1, H2)', async () => {
    says(makeTicket({ stage: 'building', working: true }));
    const a = app();
    await ready(a);
    says(makeTicket({ stage: 'ready' }));
    await a.refresh(project);
    expect(names(a)).toEqual(['done']);
    // The PR was opened another way, and the tool still says ready.
    says(makeTicket({ stage: 'ready', prUrl: PR }));
    await a.refresh(project);
    expect(names(a)).toEqual(['pr-open']);
    expect(
      inLine(a)
        .flatMap((e) => e.actions ?? [])
        .map((x) => x.label),
    ).toEqual(['Close ticket']);
    // The tool forgets the link: the notebook keeps it.
    says(makeTicket({ stage: 'ready' }));
    await a.refresh(project);
    expect(names(a)).toEqual(['pr-open']);
  });

  it('an old saved card with only removed buttons never holds the line: the new card comes', async () => {
    const old: ChatLine = {
      at: '2026-10-20T10:00:00Z',
      kind: 'approval',
      text: 'Old words',
      shown: true,
      source: 'chat',
      card: 'keep:abcd:',
      actions: ['tool-answer', 'keep-rules', 'trust', 'not-trust', 'inspect-retry'].map((kind) => ({
        kind: kind as LineAction['kind'],
        label: kind,
        value: 'v',
      })),
    };
    says(makeTicket({ stage: 'ready' }));
    const a = app();
    a.store.threads.append(chat(), [old]);
    await ready(a);
    expect(names(a)).toEqual(['done']);
    // The old line is still there, with its buttons as saved, and it never was closed or dropped.
    expect(a.store.threads.read(chat())[0]).toEqual(old);
    expect(a.store.threads.read(chat()).filter((e) => e.kind === 'dropped')).toEqual([]);
  });

  it('a card that goes and comes back between two tool steps rings once (H4)', async () => {
    says(makeTicket({ stage: 'building', working: true }));
    const a = app();
    await ready(a);
    says(makeTicket({ stage: 'ready' }));
    await a.refresh(project);
    says(makeTicket({ stage: 'ready', working: true }));
    await a.refresh(project);
    expect(inLine(a)).toEqual([]);
    says(makeTicket({ stage: 'ready' }));
    await a.refresh(project);
    expect(names(a)).toEqual(['done']);
    expect(rang).toHaveLength(1);
  });

  it('a slow Close: no card while it runs; refused, its card comes back once (H6)', async () => {
    says(makeTicket({ stage: 'pushed', prUrl: PR }));
    const a = app();
    await ready(a);
    expect(names(a)).toEqual(['pr-open']);
    fake.slow('close', 1500);
    fake.answer('close', { code: 1, stdout: '', stderr: 'the PR is not merged yet' });
    const card = inLine(a)[0]!;
    const closing = a.press(chat(), card, card.actions![0]!);
    await vi.waitFor(() => expect(fake.calls().some((c) => c.tool === 'close')).toBe(true));
    await a.refresh(project);
    expect(inLine(a)).toEqual([]);
    await closing;
    expect(names(a)).toEqual(['pr-open']);
    expect(shown(a).some((t) => t.includes('the PR is not merged yet'))).toBe(true);
  });

  it('the panel closes the card, then sends its step: a refresh between the two makes no card (H6)', async () => {
    says(makeTicket({ stage: 'pushed', prUrl: PR }));
    const a = app();
    await ready(a);
    fake.answer('close', { code: 1, stdout: '', stderr: 'the PR is not merged yet' });
    const card = inLine(a)[0]!;
    a.cardDone(chat(), cardKey(card));
    await a.refresh(project);
    expect(inLine(a)).toEqual([]);
    expect(made(a, 'pr-open')).toHaveLength(1);
    // The step comes: refused, so its card comes back once.
    await a.closeTicket(chat());
    expect(names(a)).toEqual(['pr-open']);
    expect(made(a, 'pr-open')).toHaveLength(2);
  });

  it('the panel closes a Build card: nothing is held, the Build itself takes over', async () => {
    writePlan('**Goal:** csv export\n## Task 1\n', '2026-10-29T09:00:00Z');
    says(makeTicket({ started: false }));
    const a = app();
    await ready(a);
    const card = names(a)[0];
    a.cardDone(chat(), cardKey(inLine(a)[0]!));
    await a.refresh(project);
    expect(names(a)).toEqual([card]);
  });

  it('while the chat answers you: nothing goes or comes; after, the card for the new state (H7)', async () => {
    const claude = fakeClaude('turn');
    says(makeTicket({ stage: 'ready' }));
    const a = app();
    await ready(a);
    expect(names(a)).toEqual(['done']);
    const release = claude.hold();
    // Sent as a button's words: the card's word picker is not asked.
    const talk = a.send(chat(), 'is the export tested?', [], true);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    says(makeTicket({ stage: 'pushed', prUrl: PR }));
    await a.refresh(project);
    expect(names(a)).toEqual(['done']);
    release();
    await talk;
    expect(names(a)).toEqual(['pr-open']);
  });

  it("the agent's question is open: the ticket card waits, and comes after your answer (H8)", async () => {
    fakeClaude('turn');
    says(makeTicket({ stage: 'building', working: true }));
    const a = app();
    await ready(a);
    const question: ChatLine = {
      at: new Date().toISOString(),
      kind: 'question',
      text: 'Which one?',
      shown: true,
      source: 'chat',
      actions: [{ kind: 'reply', label: 'A', value: 'A' }],
    };
    a.store.threads.append(chat(), [question]);
    says(makeTicket({ stage: 'ready' }));
    await a.refresh(project);
    expect(inLine(a).map((e) => e.text)).toEqual(['Which one?']);
    await a.send(chat(), 'A', [], true);
    expect(names(a)).toEqual(['done']);
  });

  it('a ticket that closed: "Ticket closed" once, its card goes, a restart lists it no more (H10)', async () => {
    says(makeTicket({ stage: 'pushed', prUrl: PR }));
    const a = app();
    await ready(a);
    says();
    fake.answer('ticket', makeTicket({ stage: 'closed' }));
    await a.refresh(project);
    await a.refresh(project);
    expect(shown(a).filter((t) => t === 'Ticket closed')).toHaveLength(1);
    expect(inLine(a)).toEqual([]);
    expect(a.store.notebooks.read(chat())?.stage).toBe('closed');
    const b = app();
    b.load();
    expect(b.ticket(chat())).toBeNull();
  });

  it('the list leaves a ticket out but the tool still reads it open: nothing said; it closes once later (H10)', async () => {
    const open = makeTicket({ stage: 'pushed', prUrl: PR });
    says(open);
    const a = app();
    await ready(a);
    // The list leaves it out and the first read fails (its file half written, say); the read in
    // the close comes after, and says it is still open.
    says();
    fake.fail('ticket', 'the state file is half written');
    fake.slow('ticket', 600);
    const reads = () => fake.calls().filter((c) => c.tool === 'ticket').length;
    const before = reads();
    const looking = a.refresh(project);
    await vi.waitFor(() => expect(reads()).toBe(before + 2), { timeout: 5_000 });
    rmSync(path.join(fake.dir, 'ticket.error'));
    fake.answer('ticket', open);
    await looking;
    expect(shown(a)).not.toContain('Ticket closed');
    expect(a.store.notebooks.read(chat())?.stage).toBe('pushed');
    expect(a.store.published.has(chat())).toBe(false);
    // It stays in the list: its page does not go back to the project chat.
    expect(a.ticket(chat())?.stage).toBe('pushed');
    expect(closedPosts(T)).toEqual([]);
    // The next look lists it again: it stays, with its one card.
    rmSync(path.join(fake.dir, 'ticket.delay'));
    says(open);
    await a.refresh(project);
    expect(names(a)).toEqual(['pr-open']);
    expect(made(a, 'pr-open')).toHaveLength(1);
    // Now it really closed: said once.
    says();
    fake.answer('ticket', makeTicket({ stage: 'closed', prUrl: PR }));
    await a.refresh(project);
    await a.refresh(project);
    expect(shown(a).filter((t) => t === 'Ticket closed')).toHaveLength(1);
    expect(inLine(a)).toEqual([]);
  });

  it('the plan changes while its card is open: the old card goes, the new one comes (H14)', async () => {
    writePlan('**Goal:** csv export\n## Task 1\n', '2026-10-29T09:00:00Z');
    says(makeTicket({ started: false }));
    const a = app();
    await ready(a);
    const first = names(a)[0];
    expect(first).toMatch(/^plan:/);
    writePlan('**Goal:** csv and tsv export\n## Task 1\n## Task 2\n', '2026-10-29T09:30:00Z');
    await a.refresh(project);
    expect(inLine(a)).toHaveLength(1);
    expect(names(a)[0]).not.toBe(first);
    expect(inLine(a)[0]?.text).toContain('- 2 tasks');
  });

  it('an epic approved as a whole: its plan builds with no card, once (H15)', async () => {
    fakeClaude('turn');
    const epic = {
      title: 'Polish',
      tickets: [{ key: 'a', title: 'Fix A', brief: 'a', ticketId: T, state: 'started' }],
    };
    const file = path.join(project, 'docs', 'elaia', 'epics', 'polish', 'epic.json');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(epic));
    createStore(root).approvals.set(project, 'polish', {
      approval: 'epic',
      plan: planHash(EpicSchema.parse(epic)),
      at: '2026-10-29T09:00:00Z',
    });
    writePlan('**Goal:** fix A\n## Task 1\n', '2026-10-29T09:00:00Z');
    says(makeTicket({ started: false }));
    const a = app();
    await ready(a);
    const starts = () => fake.calls().filter((c) => c.tool === 'start-work').length;
    await vi.waitFor(() => expect(starts()).toBe(1));
    await a.refresh(project);
    await a.refresh(project);
    expect(starts()).toBe(1);
    expect(a.store.threads.read(chat()).filter((e) => e.card?.startsWith('plan:'))).toEqual([]);
  });

  it('a refused Build: its Try again is the one Build button, and goes once no Build fits (H18)', async () => {
    writePlan('**Goal:** csv export\n## Task 1\n', '2026-10-29T09:00:00Z');
    fake.answer('cannot-run-alone', 'No coder agent is set.');
    says(makeTicket({ started: false }));
    const a = app();
    await ready(a);
    const card = inLine(a)[0]!;
    await a.press(
      chat(),
      card,
      card.actions!.find((x) => x.kind === 'start')!,
    );
    const labels = () => inLine(a).map((e) => e.actions?.map((x) => x.label));
    expect(labels()).toEqual([['Try again']]);
    // No plan card on top of it: one Build button.
    await a.refresh(project);
    expect(labels()).toEqual([['Try again']]);
    // Built another way: no Build fits any more, so Try again goes.
    says(makeTicket({ stage: 'ready' }));
    await a.refresh(project);
    expect(names(a)).toEqual(['done']);
  });
});
