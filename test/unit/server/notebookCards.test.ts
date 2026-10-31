import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/server/app';
import { EpicSchema, planHash } from '@/server/store/epics';
import {
  cardKey,
  cardLine,
  chatKey,
  type LineAction,
  type ChatLine,
  type Ticket,
  type ToWebview,
} from '@/shared';
import { createStore, projectKey } from '@/server/store/saved';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

// What a started ticket with no commits and an idle coder has left.
const NOT_STARTED = 'The coder has not started yet. Next: it builds the plan.';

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
const rounds = {
  id: 'rounds',
  text: 'Review: 3 rounds, 2 problems left.',
  choices: [{ id: 'stop', label: 'Stop here' }],
};
const askOf = (text: string) => ({
  id: 'qa-again',
  text,
  choices: [{ id: 'again', label: 'Check it again' }],
});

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

  it('the same question 7 times, its words changing: one card, one ring (H3)', async () => {
    says(makeTicket({ stage: 'building', working: true }));
    const a = app();
    await ready(a);
    for (let i = 1; i <= 7; i++) {
      says(makeTicket({ stage: 'testing', asks: askOf(`QA passed on older code (${i}).`) }));
      await a.refresh(project);
    }
    expect(made(a, 'ask:qa-again')).toHaveLength(1);
    expect(inLine(a).map((e) => e.text)).toEqual(['QA passed on older code (1).']);
    expect(rang).toHaveLength(1);
    expect(a.store.threads.read(chat()).filter((e) => e.kind === 'dropped')).toEqual([]);
  });

  it('a card that goes and comes back between two tool steps rings once (H4)', async () => {
    says(makeTicket({ stage: 'building', working: true }));
    const a = app();
    await ready(a);
    says(makeTicket({ stage: 'testing', asks: askOf('QA passed on older code.') }));
    await a.refresh(project);
    says(makeTicket({ stage: 'testing', working: true }));
    await a.refresh(project);
    expect(inLine(a)).toEqual([]);
    says(makeTicket({ stage: 'testing', asks: askOf('QA passed on older code.') }));
    await a.refresh(project);
    expect(names(a)).toEqual(['ask:qa-again']);
    expect(rang).toHaveLength(1);
  });

  it('you answered the question, and the tool says nothing new: not asked again, Continue instead (H5)', async () => {
    says(makeTicket({ stage: 'reviewing', asks: rounds }));
    fake.answer('answer', { said: ['Stopped. The ticket waits for you.'], prompt: null });
    const a = app();
    await ready(a);
    const card = inLine(a)[0]!;
    await a.press(chat(), card, card.actions![0]!);
    expect(shown(a)).toContain('Stopped. The ticket waits for you.');
    // Never left with no button: Continue goes on from where it stopped.
    expect(names(a)).toEqual([`build-again:${NOT_STARTED}`]);
    await a.refresh(project);
    expect(names(a)).toEqual([`build-again:${NOT_STARTED}`]);
    expect(made(a, 'ask:rounds')).toHaveLength(1);
    const presses = a.store.notebooks.read(chat())?.history.filter((l) => l.kind === 'press');
    expect(presses?.map((l) => l.kind === 'press' && l.step)).toEqual(['answer']);
    // The tool moves on, then asks again: now it is new.
    says(makeTicket({ stage: 'building', working: true }));
    await a.refresh(project);
    says(makeTicket({ stage: 'reviewing', asks: rounds }));
    await a.refresh(project);
    expect(names(a)).toEqual(['ask:rounds']);
  });

  it('an answer the tool could not take is no answer: its question comes back (H5)', async () => {
    says(makeTicket({ stage: 'reviewing', asks: rounds }));
    fake.fail('answer', 'the next step failed');
    const a = app();
    await ready(a);
    const card = inLine(a)[0]!;
    await a.press(chat(), card, card.actions![0]!);
    expect(shown(a).some((t) => t.includes('the next step failed'))).toBe(true);
    expect(names(a)).toEqual(['ask:rounds']);
    expect(a.store.notebooks.read(chat())?.history.some((l) => l.kind === 'press')).toBe(false);
    expect(rang).toEqual([]);
  });

  it('a new question comes while your answer goes to the tool: the new question shows (H5)', async () => {
    says(makeTicket({ stage: 'reviewing', asks: rounds }));
    fake.answer('answer', { said: [], prompt: null });
    fake.slow('answer', 800);
    const a = app();
    await ready(a);
    const card = inLine(a)[0]!;
    const answering = a.press(chat(), card, card.actions![0]!);
    await vi.waitFor(() => expect(fake.calls().some((c) => c.tool === 'answer')).toBe(true));
    says(makeTicket({ stage: 'testing', asks: askOf('QA passed on older code.') }));
    await a.refresh(project);
    await answering;
    expect(names(a)).toEqual(['ask:qa-again']);
  });

  it('a new fact from the tool after your answer: the card for it (H5)', async () => {
    says(makeTicket({ stage: 'reviewing', asks: rounds }));
    fake.answer('answer', { said: ['Stopped. The ticket waits for you.'], prompt: null });
    const a = app();
    await ready(a);
    const card = inLine(a)[0]!;
    await a.press(chat(), card, card.actions![0]!);
    expect(names(a)).toEqual([`build-again:${NOT_STARTED}`]);
    says(makeTicket({ stage: 'ready' }));
    await a.refresh(project);
    expect(names(a)).toEqual(['done']);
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
    says(makeTicket({ stage: 'building' }));
    const a = app();
    await ready(a);
    a.cardDone(chat(), cardKey(inLine(a)[0]!));
    await a.refresh(project);
    expect(names(a)).toEqual([`build-again:${NOT_STARTED}`]);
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

  it('the first start after this update: old cards go once, the named card comes once, no ring (H9)', async () => {
    const A = '2026-10-23-each-day-keeps-its-outline';
    const B = '2026-10-23-fly-to-an-area';
    const C = '2026-10-20-closed-meanwhile';
    const a = app();
    const old = path.join(root, 'tickets', `${projectKey(project)}.json`);
    mkdirSync(path.dirname(old), { recursive: true });
    const pushed = makeTicket({ id: A, stage: 'pushed', prUrl: PR });
    const readyB = makeTicket({ id: B, stage: 'ready' });
    writeFileSync(old, JSON.stringify({ [A]: pushed, [B]: readyB, [C]: makeTicket({ id: C }) }));
    // B's chat still has the old tracker's Done card open, with no name.
    a.store.threads.append(chat(B), [
      {
        at: '2026-10-26T18:11:31Z',
        kind: 'approval',
        text: '**Ready for you to test**\n\nStart the app to try it.',
        shown: true,
        source: 'tool',
        actions: [{ kind: 'push', label: 'Create the PR', value: B }],
      },
    ]);
    says(pushed, readyB);
    await ready(a);
    expect(names(a, A)).toEqual(['pr-open']);
    expect(names(a, B)).toEqual(['done']);
    expect(a.store.threads.read(chat(B)).filter((e) => e.kind === 'dropped')).toHaveLength(1);
    expect(rang).toEqual([]);
    expect(shown(a, C)).toEqual(['Ticket closed']);
    expect(existsSync(old)).toBe(false);
    await a.refresh(project);
    expect(made(a, 'done', B)).toHaveLength(1);
  });

  it('the first start on both old files: a ready and an asking ticket get one card each, made once, no ring (H9)', async () => {
    const R = '2026-10-23-ready-to-test';
    const Q = '2026-10-23-asks-again';
    const key = projectKey(project);
    const readyR = makeTicket({ id: R, stage: 'ready' });
    const askingQ = makeTicket({
      id: Q,
      stage: 'testing',
      asks: askOf('QA passed on older code.'),
    });
    for (const dir of ['tickets', 'views']) mkdirSync(path.join(root, dir), { recursive: true });
    writeFileSync(
      path.join(root, 'tickets', `${key}.json`),
      JSON.stringify({ [R]: readyR, [Q]: askingQ }),
    );
    writeFileSync(
      path.join(root, 'views', `${key}.json`),
      JSON.stringify({ [R]: { position: 'ready' }, [Q]: { position: 'testing' } }),
    );
    const a = app();
    // Each chat still has the old tracker's card open, with no name.
    const oldCard = (text: string, actions: LineAction[]): ChatLine => ({
      at: '2026-10-26T18:11:31Z',
      kind: 'approval',
      text,
      shown: true,
      source: 'tool',
      actions,
    });
    const answer = {
      kind: 'tool-answer' as const,
      label: 'Check it again',
      value: 'qa-again:again',
    };
    a.store.threads.append(chat(R), [
      oldCard('**Ready for you to test**\n\nStart the app to try it.', [
        { kind: 'push', label: 'Create the PR', value: R },
      ]),
    ]);
    a.store.threads.append(chat(Q), [
      oldCard('QA passed on older code.', [{ ...answer, thread: Q }]),
    ]);
    says(readyR, askingQ);
    await ready(a);
    await a.refresh(project);
    expect(names(a, R)).toEqual(['done']);
    expect(names(a, Q)).toEqual(['ask:qa-again']);
    for (const id of [R, Q]) {
      const all = a.store.threads.read(chat(id));
      // The old card went once; the named card was made once; nothing else was written.
      expect(all.filter((e) => e.kind === 'dropped')).toHaveLength(1);
      expect(all.filter((e) => e.card !== undefined)).toHaveLength(1);
      expect(all.filter((e) => e.shown)).toHaveLength(2);
      expect(all).toHaveLength(3);
    }
    expect(rang).toEqual([]);
  });

  it('something runs in the chat at its first look: once it ends, the old card goes and the named one comes (H9)', async () => {
    const B = '2026-10-23-fly-to-an-area';
    const a = app();
    a.store.threads.append(chat(B), [
      {
        at: '2026-10-26T18:11:31Z',
        kind: 'approval',
        text: '**Ready for you to test**\n\nStart the app to try it.',
        shown: true,
        source: 'tool',
        actions: [{ kind: 'push', label: 'Create the PR', value: B }],
      },
    ]);
    // A turn of B's chat runs now: it holds the chat's lock.
    const key = chatKey(chat(B));
    a.store.locks.take(key);
    says(makeTicket({ id: B, stage: 'ready' }));
    await ready(a);
    expect(names(a, B)).toEqual([undefined]);
    a.store.locks.release(key);
    await a.refresh(project);
    expect(names(a, B)).toEqual(['done']);
    await a.refresh(project);
    expect(made(a, 'done', B)).toHaveLength(1);
    expect(a.store.threads.read(chat(B)).filter((e) => e.kind === 'dropped')).toHaveLength(1);
    expect(rang).toEqual([]);
  });

  it('a restart while the first look waited: the old card still goes, the named one comes once (H9)', async () => {
    const a = app();
    a.store.threads.append(chat(), [
      {
        at: '2026-10-26T18:11:31Z',
        kind: 'approval',
        text: '**Ready for you to test**\n\nStart the app to try it.',
        shown: true,
        source: 'tool',
        actions: [{ kind: 'push', label: 'Create the PR', value: T }],
      },
    ]);
    // A turn of the chat runs at the first look, and VS Code restarts before it ends.
    a.store.locks.take(chatKey(chat()));
    says(makeTicket({ stage: 'pushed', prUrl: PR }));
    await ready(a);
    expect(a.store.notebooks.read(chat())).not.toBeNull();
    expect(names(a)).toEqual([undefined]);
    const b = app();
    b.load();
    await b.refresh(project);
    await b.refresh(project);
    expect(names(b)).toEqual(['pr-open']);
    expect(made(b, 'pr-open')).toHaveLength(1);
    expect(
      inLine(b)
        .flatMap((e) => e.actions ?? [])
        .map((x) => x.label),
    ).toEqual(['Close ticket']);
    expect(rang).toEqual([]);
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

  it('just updated: the old file knows a ticket the list left out, but the tool reads it open: nothing said (H9)', async () => {
    const C = '2026-10-20-still-open';
    const still = makeTicket({ id: C, stage: 'building', working: true });
    const old = path.join(root, 'tickets', `${projectKey(project)}.json`);
    mkdirSync(path.dirname(old), { recursive: true });
    writeFileSync(old, JSON.stringify({ [C]: still }));
    const a = app();
    // The list leaves it out and the first read fails (its file half written, say); the read
    // that would close it comes after, and says it is still open.
    says();
    fake.fail('ticket', 'the state file is half written');
    fake.slow('ticket', 600);
    const reads = () => fake.calls().filter((c) => c.tool === 'ticket').length;
    const before = reads();
    const starting = ready(a);
    await vi.waitFor(() => expect(reads()).toBe(before + 2), { timeout: 5_000 });
    rmSync(path.join(fake.dir, 'ticket.error'));
    fake.answer('ticket', still);
    await starting;
    expect(shown(a, C)).toEqual([]);
    expect(a.store.published.has(chat(C))).toBe(false);
    expect(a.ticket(chat(C))?.stage).toBe('building');
    expect(closedPosts(C)).toEqual([]);
    // The next look lists it: it gets its notebook, and nothing is said.
    rmSync(path.join(fake.dir, 'ticket.delay'));
    says(still);
    await a.refresh(project);
    expect(a.store.notebooks.read(chat(C))?.stage).toBe('building');
    expect(shown(a, C)).toEqual([]);
    // Now it really closed: said once.
    says();
    fake.answer('ticket', { ...still, stage: 'closed', working: false });
    await a.refresh(project);
    await a.refresh(project);
    expect(shown(a, C)).toEqual(['Ticket closed']);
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
