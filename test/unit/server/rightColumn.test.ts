import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App } from '@/server/app';
import type { Settings } from '@/server/store/inMemory';
import { EpicSchema } from '@/server/store/guardrails/output/epicSchema';
import { planHash } from '@/server/store/guardrails/tools/planHash';
import type { ChatLine, LineAction, Ticket, ToClient } from '@/shared';
import { createStore } from '@/server/store/saved';
import { buttonLabels, shownButtons } from '../../support/buttons';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

const T = makeTicket().id;
const PR = 'https://github.com/x/shop/pull/47';
let project: string;
let root: string;
let settings: Settings;
let fake: ReturnType<typeof fakePlugin>;
let rang: string[];
let posted: ToClient[];

const app = () => {
  const mine = rang;
  const myPosts = posted;
  return createApp({
    store: withPlugin(createStore(root), fake.plugin),
    settings: () => settings,
    post: (m) => myPosts.push(m),
    notify: (text) => mine.push(text),
    now: () => new Date().toISOString(),
  });
};
const chat = (id = T) => ({ project, thread: id });
const buttons = () => buttonLabels(posted, chat());
const lines = (a: App, id = T) => a.store.threads.read(chat(id));
const shown = (a: App, id = T) =>
  lines(a, id)
    .filter((e) => e.shown)
    .map((e) => e.text);
const says = (...tickets: Ticket[]) => fake.answer('tickets', tickets);
const started = () => fake.calls().filter((c) => c.tool === 'start-work').length;
// The panel was told this ticket closed: its pages go back to the project chat.
const closedPosts = (id: string) =>
  posted.filter((m) => m.type === 'closed' && m.ref.thread === id);
async function ready(a: App) {
  await a.addProject(project);
}

// The ticket's plan on disk, written at `at`.
function writePlan(text: string, at: string): void {
  const file = path.join(project, 'docs', 'faketool', T, 'plan.md');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  utimesSync(file, new Date(at), new Date(at));
}

// An epic you approved as a whole, with this ticket in it.
function approvedEpic(): void {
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
}

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-right-project-')));
  root = mkdtempSync(path.join(tmpdir(), 'elaia-right-store-'));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  rang = [];
  posted = [];
  settings = { plugins: [], claudePath: FAKE_CLAUDE, allowedTools: [] };
});

describe('a ready ticket is never silent', { timeout: 20_000 }, () => {
  it('rings once when its stage becomes ready, with no chat line and no turn', async () => {
    const claude = fakeClaude('turn');
    says(makeTicket({ stage: 'building', working: true }));
    const a = app();
    await ready(a);
    const before = lines(a).length;
    says(makeTicket({ stage: 'ready' }));
    await a.refresh(project);
    expect(rang).toEqual(['add csv export: ready for you to test.']);
    expect(lines(a)).toHaveLength(before);
    expect(claude.calls()).toEqual([]);
    expect(buttons()).toEqual(['Create the PR']);
    await a.refresh(project);
    await a.refresh(project);
    expect(rang).toHaveLength(1);
  });

  it('does not ring on a first look at a ticket that is ready already', async () => {
    says(makeTicket({ stage: 'ready' }));
    await ready(app());
    expect(rang).toEqual([]);
  });

  it('a reload does not ring again, and one that became ready meanwhile rings', async () => {
    says(makeTicket({ stage: 'building' }));
    const a = app();
    await ready(a);
    says(makeTicket({ stage: 'ready' }));
    await a.refresh(project);
    expect(rang).toHaveLength(1);
    const reloaded = app();
    reloaded.load();
    await reloaded.refresh(project);
    expect(rang).toHaveLength(1);
    // Saved as building, ready when Elaia looks again: you were not told yet.
    says(makeTicket({ stage: 'building' }));
    await reloaded.refresh(project);
    says(makeTicket({ stage: 'ready' }));
    const third = app();
    third.load();
    await third.refresh(project);
    expect(rang).toHaveLength(2);
  });

  it('rings again only after it leaves ready and comes back', async () => {
    says(makeTicket({ stage: 'building', working: true }));
    const a = app();
    await ready(a);
    says(makeTicket({ stage: 'ready' }));
    await a.refresh(project);
    // A tool step while ready: it did not leave.
    says(makeTicket({ stage: 'ready', working: true }));
    await a.refresh(project);
    says(makeTicket({ stage: 'ready' }));
    await a.refresh(project);
    expect(rang).toHaveLength(1);
    says(makeTicket({ stage: 'reviewing' }));
    await a.refresh(project);
    says(makeTicket({ stage: 'ready' }));
    await a.refresh(project);
    expect(rang).toHaveLength(2);
  });

  it('a stop rings nothing, and puts no button up: its chat wakes up and says why', async () => {
    const claude = fakeClaude('turn');
    says(makeTicket({ stage: 'building', working: true }));
    const a = app();
    await ready(a);
    says(makeTicket({ waitsForYou: 'e2e could not run' }));
    await a.refresh(project);
    expect(rang).toEqual([]);
    expect(buttons()).toEqual([]);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    const asked = claude.calls()[0]!;
    expect(asked.text ?? asked.stdin).toContain('e2e could not run');
  });
});

describe('the buttons follow the ticket', { timeout: 20_000 }, () => {
  it('the tool says ready with a PR open: Close ticket, never Create the PR (H1, H2)', async () => {
    says(makeTicket({ stage: 'building', working: true }));
    const a = app();
    await ready(a);
    expect(buttons()).toEqual([]);
    says(makeTicket({ stage: 'ready' }));
    await a.refresh(project);
    expect(buttons()).toEqual(['Create the PR']);
    // The PR was opened another way, and the tool still says ready.
    says(makeTicket({ stage: 'ready', prUrl: PR }));
    await a.refresh(project);
    expect(buttons()).toEqual(['Close ticket']);
    // The tool forgets the link: the notebook keeps it.
    says(makeTicket({ stage: 'ready' }));
    await a.refresh(project);
    expect(buttons()).toEqual(['Close ticket']);
    expect(shownButtons(posted, chat()).links[0]?.value).toBe(PR);
  });

  it('while the chat answers: no press shows; after, the buttons for the new state (H7)', async () => {
    const claude = fakeClaude('turn');
    says(makeTicket({ stage: 'ready' }));
    const a = app();
    await ready(a);
    expect(buttons()).toEqual(['Create the PR']);
    const release = claude.hold();
    const talk = a.send(chat(), 'is the export tested?');
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    expect(buttons()).toEqual([]);
    says(makeTicket({ stage: 'pushed', prUrl: PR }));
    await a.refresh(project);
    expect(buttons()).toEqual([]);
    release();
    await talk;
    expect(buttons()).toEqual(['Close ticket']);
  });

  it('no press shows before the agent starts either; the buttons come once the turn ended', async () => {
    const claude = fakeClaude('turn');
    says(makeTicket({ stage: 'ready' }));
    const a = app();
    await ready(a);
    // Asking the tool for the chat's rules takes a while: the turn began, no agent runs yet.
    fake.slow('ticket-rules', 400);
    const turn = a.send(chat(), 'hello');
    await a.refresh(project);
    expect(claude.calls()).toEqual([]);
    expect(buttons()).toEqual([]);
    await turn;
    expect(buttons()).toEqual(['Create the PR']);
  });

  it('a slow Close: no press while it runs; refused, its button comes back (H6)', async () => {
    says(makeTicket({ stage: 'pushed', prUrl: PR }));
    const a = app();
    await ready(a);
    expect(buttons()).toEqual(['Close ticket']);
    fake.slow('close', 1500);
    fake.answer('close', { code: 1, stdout: '', stderr: 'the PR is not merged yet' });
    const closing = a.closeTicket(chat());
    await vi.waitFor(() => expect(fake.calls().some((c) => c.tool === 'close')).toBe(true));
    await a.refresh(project);
    expect(buttons()).toEqual([]);
    await closing;
    expect(buttons()).toEqual(['Close ticket']);
    expect(shown(a).some((t) => t.includes('the PR is not merged yet'))).toBe(true);
  });

  it('a press still writes your line in the chat', async () => {
    fakeClaude('turn');
    says(makeTicket({ stage: 'pushed', prUrl: PR }));
    const a = app();
    await ready(a);
    fake.answer('close', { code: 1, stdout: '', stderr: 'no' });
    await a.closeTicket(chat());
    expect(
      lines(a)
        .filter((e) => e.kind === 'you')
        .map((e) => e.text),
    ).toEqual(['Close ticket']);
  });

  it('an old saved card holds nothing: the buttons come, and the old line stays as saved', async () => {
    const old: ChatLine = {
      at: '2026-10-20T10:00:00Z',
      kind: 'approval',
      text: 'Old words',
      shown: true,
      source: 'chat',
      card: 'keep:abcd:',
      actions: ['tool-answer', 'keep-rules', 'trust', 'merge'].map((kind) => ({
        kind: kind as LineAction['kind'],
        label: kind,
        value: 'v',
      })),
    };
    says(makeTicket({ stage: 'ready' }));
    const a = app();
    a.store.threads.append(chat(), [old]);
    await ready(a);
    expect(buttons()).toEqual(['Create the PR']);
    expect(lines(a)).toEqual([old]);
  });

  it('an old saved question holds nothing either', async () => {
    fakeClaude('turn');
    says(makeTicket({ stage: 'building', working: true }));
    const a = app();
    await ready(a);
    a.store.threads.append(chat(), [
      {
        at: new Date().toISOString(),
        kind: 'question',
        text: 'Which one?',
        shown: true,
        source: 'chat',
        actions: [{ kind: 'reply', label: 'A', value: 'A' }],
      },
    ]);
    says(makeTicket({ stage: 'ready' }));
    await a.refresh(project);
    expect(buttons()).toEqual(['Create the PR']);
  });

  it('a ticket that closed: "Ticket closed" once, no buttons, a restart lists it no more (H10)', async () => {
    says(makeTicket({ stage: 'pushed', prUrl: PR }));
    const a = app();
    await ready(a);
    says();
    fake.answer('ticket', makeTicket({ stage: 'closed' }));
    await a.refresh(project);
    await a.refresh(project);
    expect(shown(a).filter((t) => t === 'Ticket closed')).toHaveLength(1);
    expect(buttons()).toEqual([]);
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
    // The list leaves it out and the read fails (its file half written, say): one ask, and a
    // read that failed says nothing, so it stays as it was.
    says();
    fake.fail('ticket', 'the state file is half written');
    const reads = () => fake.calls().filter((c) => c.tool === 'ticket').length;
    const before = reads();
    await a.refresh(project);
    expect(reads()).toBe(before + 1);
    rmSync(path.join(fake.dir, 'ticket.error'));
    fake.answer('ticket', open);
    expect(shown(a)).not.toContain('Ticket closed');
    expect(a.store.notebooks.read(chat())?.stage).toBe('pushed');
    expect(a.store.published.has(chat())).toBe(false);
    // It stays in the list: its page does not go back to the project chat.
    expect(a.ticket(chat())?.stage).toBe('pushed');
    expect(closedPosts(T)).toEqual([]);
    says(open);
    await a.refresh(project);
    expect(buttons()).toEqual(['Close ticket']);
    // Now it really closed: said once.
    says();
    fake.answer('ticket', makeTicket({ stage: 'closed', prUrl: PR }));
    await a.refresh(project);
    await a.refresh(project);
    expect(shown(a).filter((t) => t === 'Ticket closed')).toHaveLength(1);
    expect(buttons()).toEqual([]);
  });

  it('the plan changes: the new goal shows on the next refresh, and the chat holds no line (H14)', async () => {
    writePlan('**Goal:** csv export\n## Task 1\n', '2026-10-29T09:00:00Z');
    says(makeTicket({ started: false }));
    const a = app();
    await ready(a);
    expect(buttons()).toEqual(['Build']);
    expect(shownButtons(posted, chat()).says).toContain('Goal: csv export');
    writePlan('**Goal:** csv and tsv export\n## Task 1\n## Task 2\n', '2026-10-29T09:30:00Z');
    await a.refresh(project);
    const b = shownButtons(posted, chat());
    expect(b.says).toEqual(['Plan ready: add csv export', 'Goal: csv and tsv export', '2 tasks']);
    expect(b.buttons.map((x) => x.label)).toEqual(['Build']);
    expect(lines(a)).toEqual([]);
  });

  it('the tool cannot be used now: the tickets stay, with no buttons', async () => {
    says(makeTicket({ stage: 'ready' }));
    const a = app();
    await ready(a);
    expect(buttons()).toEqual(['Create the PR']);
    a.store.projects.setTool(project, 'gone-tool', null);
    await a.refresh(project);
    expect(a.ticket(chat())?.stage).toBe('ready');
    expect(buttons()).toEqual([]);
  });
});

describe('Create the PR', { timeout: 20_000 }, () => {
  it('a push you stopped: its button comes back, so you can press it again', async () => {
    const claude = fakeClaude('turn');
    const release = claude.hold();
    says(makeTicket({ stage: 'ready' }));
    fake.answer('push-prompt', '/tool:push T');
    const a = app();
    await ready(a);
    expect(buttons()).toEqual(['Create the PR']);
    const pushing = a.push(chat());
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    expect(buttons()).toEqual([]);
    a.stop(chat());
    await pushing;
    release();
    expect(buttons()).toEqual(['Create the PR']);
  });

  it('a push that worked: no Create the PR again', async () => {
    fakeClaude('turn');
    says(makeTicket({ stage: 'ready' }));
    fake.answer('push-prompt', '/tool:push T');
    const a = app();
    await ready(a);
    // The push moved the ticket on while the turn ran.
    says(makeTicket({ stage: 'pushed', prUrl: 'https://x/pull/1' }));
    await a.push(chat());
    expect(buttons()).toEqual(['Close ticket']);
  });

  it('two quick presses run one push turn, and your line shows once', async () => {
    const claude = fakeClaude('turn');
    says(makeTicket({ stage: 'ready' }));
    fake.answer('push-prompt', '/tool:push T');
    fake.slow('push-prompt', 200);
    const a = app();
    await ready(a);
    const first = a.push(chat());
    expect(buttons()).toEqual([]);
    await a.push(chat());
    await first;
    expect(claude.calls()).toHaveLength(1);
    expect(
      lines(a)
        .filter((e) => e.kind === 'you')
        .map((e) => e.text),
    ).toEqual(['Create the PR']);
  });

  it('a fresh chat whose first message is a skill command gets the thread with the message', async () => {
    const claude = fakeClaude('turn');
    says(makeTicket({ stage: 'ready' }));
    fake.answer('push-prompt', '/tool:push T');
    const a = app();
    await ready(a);
    await a.push(chat());
    const args = claude.calls()[0]!.args;
    // The system prompt is rendered fresh each turn: a thread there would be gone next turn.
    expect(args[args.indexOf('--append-system-prompt') + 1]).not.toMatch(/You are continuing/);
    expect(readFileSync(a.store.live.file(chat()), 'utf8')).toMatch(/You are continuing ticket/);
  });

  it('a long thread still fits in what Claude reads in full from a hook (10,000 characters)', async () => {
    const claude = fakeClaude('turn');
    says(makeTicket({ stage: 'ready' }));
    fake.answer('push-prompt', '/tool:push T');
    const a = app();
    await ready(a);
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
    await a.push(chat());
    expect(claude.calls()).toHaveLength(1);
    const live = readFileSync(a.store.live.file(chat()), 'utf8');
    expect(live.length).toBeLessThan(10_000);
    expect(live.startsWith('Elaia, live:')).toBe(true);
    expect(live).toMatch(/You are continuing ticket/);
    // The newest messages are kept, the oldest go first.
    expect(live).toMatch(/\[Agent\] 19 word/);
    expect(live).not.toMatch(/\[Agent\] 0 word/);
  });
});

describe('what the chat is told about the screen', { timeout: 20_000 }, () => {
  const live = (a: App) => readFileSync(a.store.live.file(chat()), 'utf8');

  it('names the buttons on screen, in the right column', async () => {
    fakeClaude('turn');
    says(makeTicket({ stage: 'ready' }));
    const a = app();
    await ready(a);
    await a.send(chat(), 'where is it?');
    expect(live(a)).toContain('My screen shows the buttons [Create the PR] in its right column.');
  });

  it('says so when there are none', async () => {
    fakeClaude('turn');
    says(makeTicket({ stage: 'building' }));
    const a = app();
    await ready(a);
    await a.send(chat(), 'where is it?');
    expect(live(a)).toContain('My screen shows no buttons.');
  });
});

describe('an epic approved as a whole', { timeout: 20_000 }, () => {
  it('its plan builds by itself, once (H15)', async () => {
    fakeClaude('turn');
    approvedEpic();
    writePlan('**Goal:** fix A\n## Task 1\n', '2026-10-29T09:00:00Z');
    says(makeTicket({ started: false }));
    const a = app();
    await ready(a);
    await vi.waitFor(() => expect(started()).toBe(1));
    await a.refresh(project);
    await a.refresh(project);
    expect(started()).toBe(1);
    expect(lines(a).map((e) => e.kind)).not.toContain('approval');
  });

  it('waits for a running turn, then builds once', async () => {
    const claude = fakeClaude('turn');
    approvedEpic();
    says(makeTicket({ started: false }));
    const a = app();
    await ready(a);
    const release = claude.hold();
    const talk = a.send(chat(), 'hello');
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    writePlan('**Goal:** fix A\n## Task 1\n', '2026-10-29T09:00:00Z');
    await a.refresh(project);
    expect(started()).toBe(0);
    release();
    await talk;
    await vi.waitFor(() => expect(started()).toBe(1));
  });

  it('a start that failed is not tried again: the chat says why, and Build shows', async () => {
    fakeClaude('turn');
    approvedEpic();
    writePlan('**Goal:** fix A\n## Task 1\n', '2026-10-29T09:00:00Z');
    fake.answer('cannot-run-alone', 'No coder agent is set.');
    says(makeTicket({ started: false }));
    const a = app();
    await ready(a);
    await vi.waitFor(() => expect(shown(a)).toContain('No coder agent is set.'));
    await a.refresh(project);
    await a.refresh(project);
    expect(shown(a).filter((t) => t === 'No coder agent is set.')).toHaveLength(1);
    expect(buttons()).toEqual(['Build']);
  });

  it('a plan you only approved ticket by ticket waits for your Build', async () => {
    const epic = {
      title: 'Polish',
      tickets: [{ key: 'a', title: 'Fix A', brief: 'a', ticketId: T, state: 'started' }],
    };
    const file = path.join(project, 'docs', 'elaia', 'epics', 'polish', 'epic.json');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(epic));
    createStore(root).approvals.set(project, 'polish', {
      approval: 'ticket',
      plan: planHash(EpicSchema.parse(epic)),
      at: '2026-10-29T09:00:00Z',
    });
    writePlan('**Goal:** fix A\n## Task 1\n', '2026-10-29T09:00:00Z');
    says(makeTicket({ started: false }));
    const a = app();
    await ready(a);
    expect(started()).toBe(0);
    expect(buttons()).toEqual(['Build']);
  });
});

describe('a worktree deleted by hand', { timeout: 20_000 }, () => {
  const gone = () => makeTicket({ stage: 'building', worktree: '.worktrees/gone' });

  it('shows one plain line with Close ticket and Cancel ticket, and rings once', async () => {
    says(gone());
    const a = app();
    await ready(a);
    // Gone on one look only: a close still running is not caught half-way.
    expect(buttons()).toEqual([]);
    await a.refresh(project);
    expect(buttons()).toEqual(['Close ticket', 'Cancel ticket']);
    expect(shownButtons(posted, chat()).says[0]).toContain('The worktree folder is gone');
    expect(rang).toEqual(['add csv export: its worktree folder is gone.']);
    await a.refresh(project);
    expect(rang).toHaveLength(1);
    expect(lines(a)).toEqual([]);
  });

  it('the folder comes back: the buttons go', async () => {
    says(gone());
    const a = app();
    await ready(a);
    await a.refresh(project);
    expect(buttons()).toEqual(['Close ticket', 'Cancel ticket']);
    mkdirSync(path.join(project, '.worktrees', 'gone'), { recursive: true });
    await a.refresh(project);
    expect(buttons()).toEqual([]);
  });
});
