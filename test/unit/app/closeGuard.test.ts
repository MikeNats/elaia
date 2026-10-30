import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/app';
import {
  cardKey,
  cardLine,
  threadKey,
  type Ticket,
  type ThreadRef,
  type ThreadEntry,
} from '@/shared';
import { createStore } from '@/store';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

const T = '2026-10-13-add-csv-export';
let project: string;
let worktree: string;
let store: ReturnType<typeof createStore>;
let settings: Settings;
let fake: ReturnType<typeof fakePlugin>;
let made: App[] = [];

const app = () => {
  const a = createApp({
    store: withPlugin(store, fake.plugin),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    isLeader: () => true,
    now: () => new Date().toISOString(),
  });
  made.push(a);
  return a;
};
const ref = (): ThreadRef => ({ project, thread: T });
const started = (over: Partial<Ticket>) =>
  makeTicket({ id: T, started: true, stage: 'building', worktree, ...over });
const planned = () => makeTicket({ id: T, started: false, stage: 'planned' });
const errors = (a: App) =>
  a.store.threads
    .read(ref())
    .filter((e) => e.kind === 'error')
    .map((e) => e.text);
const ran = (tool: string) => fake.calls().some((c) => c.tool === tool);
const lockFile = () =>
  path.join(
    store.root,
    'locks',
    `${createHash('sha1').update(threadKey(ref())).digest('hex')}.json`,
  );
// Another VS Code window runs a turn of this chat now: its live pid, a fresh time.
function otherWindow(): void {
  mkdirSync(path.join(store.root, 'locks'), { recursive: true });
  writeFileSync(lockFile(), JSON.stringify({ pid: process.ppid, at: Date.now() }));
}
const buildCards = (a: App) =>
  a.store.threads.read(ref()).filter((e) => e.actions?.some((x) => x.kind === 'start'));
async function ready(a: App) {
  await a.addProject(project);
  await a.useTool(project, 'faketool');
}
const PR = 'https://github.com/x/shop/pull/47';
const DISK_FULL = 'ENOSPC: no space left on device';
// The disk is full once: the next notebook write fails.
function failNotebookOnce(): void {
  const write = store.notebooks.write;
  store.notebooks.write = () => {
    store.notebooks.write = write;
    throw new Error(DISK_FULL);
  };
}
const openCard = (a: App): ThreadEntry | null => {
  const all = a.store.threads.read(ref());
  return all[cardLine(all).open] ?? null;
};
const closeButton = (card: ThreadEntry) => card.actions!.find((x) => x.kind === 'close')!;
const closes = () => fake.calls().filter((c) => c.tool === 'close').length;

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-guard-project-')));
  worktree = path.join(project, '.worktrees', T);
  mkdirSync(worktree, { recursive: true });
  store = createStore(mkdtempSync(path.join(tmpdir(), 'elaia-guard-store-')));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  // The tool shows it working: no card, so your words go straight to the chat.
  fake.answer('tickets', [started({ stage: 'pushed', working: true })]);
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
afterEach(() => {
  for (const a of made) a.dispose();
  made = [];
});

describe('Close and Cancel wait while an agent works in the ticket', { timeout: 20_000 }, () => {
  it('the chat answers here: refused in plain words, and the tool runs nothing', async () => {
    const claude = fakeClaude('turn');
    const a = app();
    await ready(a);
    const release = claude.hold();
    const talk = a.send(ref(), 'hello');
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    await a.closeTicket(ref());
    expect(errors(a).at(-1)).toBe(
      'The chat is still answering. Wait for it, or press Stop, then close the ticket.',
    );
    expect(ran('close')).toBe(false);
    release();
    await talk;
  });

  it('another VS Code window runs this chat (its Build, say): refused; Close works once it ends', async () => {
    fakeClaude('turn');
    const a = app();
    await ready(a);
    otherWindow();
    await a.closeTicket(ref());
    expect(errors(a).at(-1)).toBe(
      "This ticket's chat is busy in another VS Code window. Wait for it there, then close the ticket.",
    );
    expect(ran('close')).toBe(false);
    rmSync(lockFile());
    await a.closeTicket(ref());
    expect(ran('close')).toBe(true);
  });

  it('Cancel is refused the same way', async () => {
    fakeClaude('turn');
    const a = app();
    await ready(a);
    otherWindow();
    await a.cancelTicket(ref());
    expect(errors(a).at(-1)).toBe(
      "This ticket's chat is busy in another VS Code window. Wait for it there, then cancel the ticket.",
    );
    expect(ran('cancel')).toBe(false);
  });
});

describe('a Build shows in every window from the press on', { timeout: 20_000 }, () => {
  it("while the worktree is made, the chat's lock is this window's; it goes when the Build ends", async () => {
    fakeClaude('turn');
    fake.answer('tickets', [planned()]);
    fake.slow('start-work', 500);
    const a = app();
    await ready(a);
    fake.answer('tickets', [started({ stage: 'planned' })]);
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(ran('start-work')).toBe(true));
    const lock = JSON.parse(readFileSync(lockFile(), 'utf8')) as { pid: number; endedAt?: number };
    expect(lock.pid).toBe(process.pid);
    expect(lock.endedAt).toBeUndefined();
    await build;
    expect(existsSync(lockFile())).toBe(false);
  });

  it('Build while another window runs this chat: nothing runs; it says why, with Try again', async () => {
    const claude = fakeClaude('turn');
    fake.answer('tickets', [planned()]);
    const a = app();
    await ready(a);
    otherWindow();
    await a.startTicket(ref(), T);
    expect(ran('start-work')).toBe(false);
    expect(claude.calls()).toHaveLength(0);
    const refused = a.store.threads
      .read(ref())
      .filter((e) => e.kind === 'error')
      .at(-1);
    expect(refused?.text).toBe(
      "This ticket's chat is busy in another VS Code window. Wait for it there, then build.",
    );
    expect(refused?.actions?.map((x) => x.label)).toEqual(['Try again']);
    const you = a.store.threads.read(ref()).filter((e) => e.kind === 'you');
    expect(you.at(-1)?.text).toBe('Build: add csv export');
  });

  it('no Build again card while another window runs this chat; it comes once that ends (passes before too)', async () => {
    fakeClaude('turn');
    fake.answer('tickets', [started({ stage: 'building' })]);
    const a = app();
    otherWindow();
    await ready(a);
    expect(buildCards(a)).toHaveLength(0);
    rmSync(lockFile());
    await a.refresh(project);
    expect(buildCards(a)).toHaveLength(1);
  });

  it('your press cannot be written into the notebook: it says why, and the chat is not stuck', async () => {
    fakeClaude('turn');
    fake.answer('tickets', [planned()]);
    const a = app();
    await ready(a);
    // The notebook write of your Build press fails.
    failNotebookOnce();
    await a.startTicket(ref(), T);
    expect(existsSync(lockFile())).toBe(false);
    expect(errors(a).at(-1)).toBe(DISK_FULL);
  });
});

describe('while Close or Cancel runs, no agent starts in the ticket', { timeout: 20_000 }, () => {
  it('a message typed meanwhile is refused in plain words; no turn starts, then or later', async () => {
    const claude = fakeClaude('turn');
    const a = app();
    await ready(a);
    fake.slow('close', 1000);
    const closing = a.closeTicket(ref());
    await vi.waitFor(() => expect(ran('close')).toBe(true));
    await a.send(ref(), 'how is it going?');
    expect(errors(a).at(-1)).toBe('This ticket is being closed. Wait for it to finish.');
    await closing;
    expect(claude.calls()).toHaveLength(0);
  });

  it('close typed again meanwhile: refused, and the tool closes once', async () => {
    fakeClaude('turn');
    const a = app();
    await ready(a);
    fake.slow('close', 1000);
    const closing = a.closeTicket(ref());
    await vi.waitFor(() => expect(ran('close')).toBe(true));
    await a.send(ref(), 'close');
    expect(errors(a).at(-1)).toBe('This ticket is being closed. Wait for it to finish.');
    await closing;
    expect(closes()).toBe(1);
  });

  it('a turn held for Trust, let go during a Close: refused in plain words; no agent starts', async () => {
    writeFileSync(path.join(project, '.mcp.json'), '{"mcpServers":{"db":{"command":"npx db"}}}');
    const claude = fakeClaude('turn');
    const a = app();
    await ready(a);
    await a.send(ref(), 'hello');
    expect(claude.calls()).toHaveLength(0);
    const hash =
      store.threads
        .read(ref())
        .flatMap((e) => e.actions ?? [])
        .find((x) => x.kind === 'trust')?.value ?? '';
    // Another window pressed Trust: the Close can run, and this window still holds the message.
    store.trusted.set(project, hash);
    fake.slow('close', 1000);
    const closing = a.closeTicket(ref());
    await vi.waitFor(() => expect(ran('close')).toBe(true));
    await a.trust(project, hash);
    expect(errors(a).at(-1)).toBe('This ticket is being closed. Wait for it to finish.');
    await closing;
    expect(claude.calls()).toHaveLength(0);
  });

  it('Create the PR pressed during a Close: refused in plain words; no agent starts', async () => {
    const claude = fakeClaude('turn');
    const a = app();
    await ready(a);
    fake.slow('close', 1000);
    const closing = a.closeTicket(ref());
    await vi.waitFor(() => expect(ran('close')).toBe(true));
    await a.push(ref());
    expect(errors(a).at(-1)).toBe('This ticket is being closed. Wait for it to finish.');
    await closing;
    expect(claude.calls()).toHaveLength(0);
  });

  it('Create the PR or Merge it during a Close: refused before its step, so no press is noted', async () => {
    fakeClaude('turn');
    const a = app();
    await ready(a);
    fake.slow('close', 1000);
    const closing = a.closeTicket(ref());
    await vi.waitFor(() => expect(ran('close')).toBe(true));
    await a.push(ref());
    await a.merge(ref());
    expect(errors(a).slice(-2)).toEqual([
      'This ticket is being closed. Wait for it to finish.',
      'This ticket is being closed. Wait for it to finish.',
    ]);
    await closing;
    const steps = (a.store.notebooks.read(ref())?.history ?? []).flatMap((h) =>
      h.kind === 'press' ? [h.step] : [],
    );
    expect(steps).toEqual(['close']);
  });

  it('Cancel: a message meanwhile is refused the same way', async () => {
    const claude = fakeClaude('turn');
    const a = app();
    await ready(a);
    fake.slow('cancel', 1000);
    const cancelling = a.cancelTicket(ref());
    await vi.waitFor(() => expect(ran('cancel')).toBe(true));
    await a.send(ref(), 'hello');
    expect(errors(a).at(-1)).toBe('This ticket is being cancelled. Wait for it to finish.');
    await cancelling;
    expect(claude.calls()).toHaveLength(0);
  });

  it("another window's Build meanwhile is refused: the chat's lock is this window's while the tool works", async () => {
    fakeClaude('turn');
    const a = app();
    await ready(a);
    fake.slow('close', 1000);
    const closing = a.closeTicket(ref());
    await vi.waitFor(() => expect(ran('close')).toBe(true));
    // Another window reads a live pid not its own, with no end: busy, so its Build is refused.
    const lock = JSON.parse(readFileSync(lockFile(), 'utf8')) as { pid: number; endedAt?: number };
    expect(lock.pid).toBe(process.pid);
    expect(lock.endedAt).toBeUndefined();
    await closing;
    expect(existsSync(lockFile())).toBe(false);
  });

  it('a Build pressed here meanwhile is refused too, and makes no worktree', async () => {
    fakeClaude('turn');
    fake.answer('tickets', [planned()]);
    const a = app();
    await ready(a);
    fake.slow('cancel', 1000);
    const cancelling = a.cancelTicket(ref());
    await vi.waitFor(() => expect(ran('cancel')).toBe(true));
    await a.startTicket(ref(), T);
    expect(errors(a).at(-1)).toBe('This ticket is being cancelled. Wait for it to finish.');
    await cancelling;
    expect(ran('start-work')).toBe(false);
  });

  it('a refused close: its card comes back as soon as it ends (H3)', async () => {
    fakeClaude('turn');
    fake.answer('tickets', [started({ stage: 'pushed', prUrl: PR })]);
    const a = app();
    await ready(a);
    const card = openCard(a);
    expect(card?.card).toBe('pr-open');
    fake.slow('close', 500);
    fake.answer('close', { code: 1, stdout: '', stderr: 'the pull request is still open' });
    await a.press(ref(), card!, closeButton(card!));
    expect(openCard(a)?.card).toBe('pr-open');
    expect(errors(a).at(-1)).toContain('the pull request is still open');
  });

  it('your Close cannot be written into the notebook: the error shows, and its card comes back', async () => {
    fakeClaude('turn');
    fake.answer('tickets', [started({ stage: 'pushed', prUrl: PR })]);
    const a = app();
    await ready(a);
    const card = openCard(a)!;
    failNotebookOnce();
    await expect(a.press(ref(), card, closeButton(card))).rejects.toThrow(DISK_FULL);
    expect(openCard(a)?.card).toBe('pr-open');
    expect(ran('close')).toBe(false);
  });
});

describe('the rules to keep: the guard starts at the busy check', { timeout: 20_000 }, () => {
  const RULE = { id: '1-aaaaaaaa', text: 'never log request bodies', from: 'you' };
  const reads = () => fake.calls().filter((c) => c.tool === 'rules-to-keep').length;

  it("a message typed while Close reads the tool's rules is refused", async () => {
    const claude = fakeClaude('turn');
    // Not working: the rules card can show.
    fake.answer('tickets', [started({ stage: 'pushed', prUrl: PR })]);
    fake.answer('rules-to-keep', [RULE]);
    const a = app();
    await ready(a);
    fake.slow('rules-to-keep', 1000);
    const closing = a.closeTicket(ref());
    await vi.waitFor(() => expect(reads()).toBe(1));
    await a.send(ref(), 'how is it going?');
    expect(errors(a).at(-1)).toBe('This ticket is being closed. Wait for it to finish.');
    await closing;
    expect(openCard(a)?.card).toMatch(/^keep:/);
    expect(claude.calls()).toHaveLength(0);
  });

  it("a message typed while the rules card's Close reads the list again is refused", async () => {
    const claude = fakeClaude('turn');
    // Not working: the rules card can show.
    fake.answer('tickets', [started({ stage: 'pushed', prUrl: PR })]);
    fake.answer('rules-to-keep', [RULE]);
    const a = app();
    await ready(a);
    await a.closeTicket(ref());
    const card = openCard(a)!;
    fake.slow('rules-to-keep', 1000);
    // One rule: Keep is the last press, so the close comes next.
    const keep = card.actions!.find((x) => x.label === 'Keep')!;
    const pressing = a.press(ref(), card, keep);
    await vi.waitFor(() => expect(reads()).toBe(2));
    await a.send(ref(), 'how is it going?');
    expect(errors(a).at(-1)).toBe('This ticket is being closed. Wait for it to finish.');
    await pressing;
    expect(closes()).toBe(1);
    expect(claude.calls()).toHaveLength(0);
  });

  it("the panel's own rules click: a message typed during the re-read is refused; the tool closes once", async () => {
    const claude = fakeClaude('turn');
    fake.answer('tickets', [started({ stage: 'pushed', prUrl: PR })]);
    fake.answer('rules-to-keep', [RULE]);
    const a = app();
    await ready(a);
    await a.closeTicket(ref());
    const card = openCard(a)!;
    const keep = card.actions!.find((x) => x.label === 'Keep')!;
    fake.slow('rules-to-keep', 1000);
    // As the panel does: the card closes, then its button's message comes.
    a.cardDone(ref(), cardKey(card));
    const pressing = a.keepRules(ref(), keep.value);
    await vi.waitFor(() => expect(reads()).toBe(2));
    await a.send(ref(), 'how is it going?');
    expect(errors(a).at(-1)).toBe('This ticket is being closed. Wait for it to finish.');
    await pressing;
    expect(closes()).toBe(1);
    expect(claude.calls()).toHaveLength(0);
  });
});
