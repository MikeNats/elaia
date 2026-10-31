import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/server/app';
import { cardLine, ToHostSchema, type ChatLine, type ChatRef, type Ticket } from '@/shared';
import { createStore } from '@/server/store/saved';
import { NOT_TRUSTED_TOOL } from '@/server/services/tools';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

const T = '2026-10-13-add-csv-export';
const PR = 'https://github.com/x/shop/pull/47';
const R1 = { id: '1-aaaaaaaa', text: 'never log request bodies', from: 'you' };
const R2 = { id: '2-bbbbbbbb', text: 'parser helpers stay in parser/', from: 'agent' };
const R3 = { id: '3-cccccccc', text: 'tests use the real database', from: 'agent' };
let project: string;
let worktree: string;
let store: ReturnType<typeof createStore>;
let settings: Settings;
let fake: ReturnType<typeof fakePlugin>;
let made: App[] = [];

const app = (isLeader = () => true) => {
  const a = createApp({
    store: withPlugin(store, fake.plugin),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    isLeader,
    now: () => new Date().toISOString(),
  });
  made.push(a);
  return a;
};
const ref = (): ChatRef => ({ project, thread: T });
const ticket = (over: Partial<Ticket> = {}) =>
  makeTicket({ id: T, stage: 'pushed', worktree, ...over });
const openCard = (a: App): ChatLine | null => {
  const all = a.store.threads.read(ref());
  return all[cardLine(all).open] ?? null;
};
const labels = (a: App) => openCard(a)?.actions?.map((x) => x.label) ?? [];
const texts = (a: App, kind: ChatLine['kind']) =>
  a.store.threads
    .read(ref())
    .filter((e) => e.kind === kind)
    .map((e) => e.text);
const closes = () =>
  fake
    .calls()
    .filter((c) => c.tool === 'close')
    .map((c) => c.args);
// Presses a button of the open card, as the panel does.
async function press(a: App, label: string) {
  const card = openCard(a);
  const action = card?.actions?.find((x) => x.label === label);
  if (!card || !action) throw new Error(`no open button ${label}`);
  await a.press(ref(), card, action);
}
async function ready(a: App) {
  await a.addProject(project);
  await a.useTool(project, 'faketool');
}

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-rules-project-')));
  worktree = path.join(project, '.worktrees', T);
  mkdirSync(worktree, { recursive: true });
  store = createStore(mkdtempSync(path.join(tmpdir(), 'elaia-rules-store-')));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('tickets', [ticket()]);
  fake.answer('rules-to-keep', [R1, R2]);
  fakeClaude('turn');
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

describe('the rules-to-keep card', { timeout: 20_000 }, () => {
  it('Close with rules waiting: one card lists them all first, and nothing closes yet', async () => {
    const a = app();
    await ready(a);
    await a.closeTicket(ref());
    expect(openCard(a)?.card).toMatch(/^keep:[0-9a-f]{8}:$/);
    expect(labels(a)).toEqual(['Keep', 'Drop', 'Keep all', 'Drop all']);
    expect(openCard(a)?.text).toContain('1. From you: never log request bodies');
    expect(openCard(a)?.text).toContain('2. From an agent: parser helpers stay in parser/');
    expect(openCard(a)?.text).toContain('Rule 1: keep it?');
    expect(closes()).toEqual([]);
  });

  it('Keep, then Drop: the close keeps the first, drops the second, and cleans up', async () => {
    const a = app();
    await ready(a);
    await a.closeTicket(ref());
    await press(a, 'Keep');
    expect(labels(a)).toEqual(['Keep', 'Drop']);
    expect(openCard(a)?.text).toContain('never log request bodies — kept');
    fake.answer('tickets', []);
    fake.answer('ticket', ticket({ stage: 'closed' }));
    await press(a, 'Drop');
    expect(closes()).toEqual([{ id: T, rules: { keep: [R1.id], drop: [R2.id] } }]);
    expect(existsSync(a.store.threads.file(ref()))).toBe(false);
    expect(a.store.notebooks.read(ref())).toBeNull();
  });

  it('three rules: Keep, then Drop the rest', async () => {
    fake.answer('rules-to-keep', [R1, R2, R3]);
    const a = app();
    await ready(a);
    await a.closeTicket(ref());
    await press(a, 'Keep');
    expect(labels(a)).toEqual(['Keep', 'Drop', 'Keep the rest', 'Drop the rest']);
    await press(a, 'Drop the rest');
    expect(closes()).toEqual([{ id: T, rules: { keep: [R1.id], drop: [R2.id, R3.id] } }]);
  });

  it('Keep all on the first card keeps every rule', async () => {
    const a = app();
    await ready(a);
    await a.closeTicket(ref());
    await press(a, 'Keep all');
    expect(closes()).toEqual([{ id: T, rules: { keep: [R1.id, R2.id], drop: [] } }]);
  });

  it('one rule: only Keep and Drop', async () => {
    fake.answer('rules-to-keep', [R1]);
    const a = app();
    await ready(a);
    await a.closeTicket(ref());
    expect(labels(a)).toEqual(['Keep', 'Drop']);
  });

  it('the rules changed before the last press: they show again from rule 1, and nothing closes', async () => {
    const a = app();
    await ready(a);
    await a.closeTicket(ref());
    await press(a, 'Keep');
    fake.answer('rules-to-keep', [R1, R3]);
    await press(a, 'Drop');
    expect(texts(a, 'progress')).toContain(
      'The rules changed since that card. Here they are again.',
    );
    expect(openCard(a)?.text).toContain('tests use the real database');
    expect(openCard(a)?.text).not.toContain('— kept');
    expect(closes()).toEqual([]);
  });

  it("typed words never keep a rule; the button's own name does", async () => {
    const a = app();
    await ready(a);
    await a.closeTicket(ref());
    await a.send(ref(), 'yes ok');
    expect(openCard(a)?.text).not.toContain('— kept');
    await a.send(ref(), 'Keep');
    expect(openCard(a)?.text).toContain('never log request bodies — kept');
    expect(closes()).toEqual([]);
  });

  it('the Done card makes way for the rules card, and comes back when the close fails', async () => {
    fake.answer('tickets', [ticket({ stage: 'ready' })]);
    fake.answer('rules-to-keep', [R1]);
    const a = app();
    await ready(a);
    expect(openCard(a)?.card).toBe('done');
    await a.closeTicket(ref());
    expect(labels(a)).toEqual(['Keep', 'Drop']);
    fake.fail('close', 'uncommitted changes in the worktree');
    await press(a, 'Keep');
    expect(openCard(a)?.card).toBe('done');
    expect(texts(a, 'error').some((t) => t.includes('uncommitted changes'))).toBe(true);
  });

  it('a reload between two presses: the answers so far are in the notebook', async () => {
    const a = app();
    await ready(a);
    await a.closeTicket(ref());
    await press(a, 'Keep');
    a.dispose();
    // VS Code reloaded: a new app on the same store.
    const b = app();
    await ready(b);
    expect(openCard(b)?.text).toContain('never log request bodies — kept');
    const card = openCard(b);
    const drop = card?.actions?.find((x) => x.label === 'Drop');
    if (!card || !drop) throw new Error('no Drop button');
    await b.press(ref(), card, drop);
    expect(closes()).toEqual([{ id: T, rules: { keep: [R1.id], drop: [R2.id] } }]);
  });

  it('not trusted: no rules card, and the close says why', async () => {
    writeFileSync(path.join(project, '.mcp.json'), '{"mcpServers":{"db":{"command":"npx db"}}}');
    const a = app();
    await ready(a);
    await a.closeTicket(ref());
    expect(labels(a)).not.toContain('Keep');
    expect(fake.calls().some((c) => c.tool === 'rules-to-keep')).toBe(false);
    expect(texts(a, 'error').some((t) => t.includes(NOT_TRUSTED_TOOL))).toBe(true);
  });

  it('a press while the chat answers: refused like Close; the card comes back after', async () => {
    const claude = fakeClaude('turn');
    const a = app();
    await ready(a);
    await a.closeTicket(ref());
    const card = openCard(a);
    const keep = card?.actions?.[0];
    if (!card || !keep) throw new Error('no rules card');
    const release = claude.hold();
    const talk = a.send(ref(), 'what does rule 2 mean?');
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    await a.press(ref(), card, keep);
    expect(texts(a, 'error').at(-1)).toBe(
      'The chat is still answering. Wait for it, or press Stop, then close the ticket.',
    );
    expect(closes()).toEqual([]);
    release();
    await talk;
    await a.refresh(project);
    expect(labels(a)).toEqual(['Keep', 'Drop', 'Keep all', 'Drop all']);
  });

  it('the ticket moves while the card is open: the card for the new state comes instead', async () => {
    const a = app();
    await ready(a);
    await a.closeTicket(ref());
    expect(openCard(a)?.card).toMatch(/^keep:/);
    fake.answer('tickets', [ticket({ prUrl: PR })]);
    await a.refresh(project);
    expect(openCard(a)?.card).toBe('pr-open');
  });

  it('pressed in a window that does not keep the chats: a plain line, and nothing closes', async () => {
    const leader = app(() => true);
    await ready(leader);
    const second = app(() => false);
    await ready(second);
    await second.closeTicket(ref());
    expect(texts(second, 'error').at(-1)).toBe(
      'The rules to keep are answered in your other VS Code window, which keeps this chat. Close it there.',
    );
    expect(closes()).toEqual([]);
  });

  it('the trust list cannot be read at Close: its reason shows, and the card comes back', async () => {
    const a = app();
    await ready(a);
    fake.fail('trust-items', 'the trust list broke');
    await press(a, 'Close ticket');
    expect(texts(a, 'error').some((t) => t.includes('the trust list broke'))).toBe(true);
    expect(closes()).toEqual([]);
    // The tool reads again: the card you pressed comes back.
    rmSync(path.join(fake.dir, 'trust-items.error'));
    await a.refresh(project);
    expect(openCard(a)?.card).toBe('pushed');
  });

  it("Close while the tool still works: no rules line; the tool's own close says why", async () => {
    fake.answer('tickets', [ticket({ working: true })]);
    const a = app();
    await ready(a);
    fake.fail('close', 'the coder is still running');
    await a.closeTicket(ref());
    expect(closes()).toEqual([{ id: T }]);
    expect(texts(a, 'error').some((t) => t.includes('the coder is still running'))).toBe(true);
    expect(fake.calls().some((c) => c.tool === 'rules-to-keep')).toBe(false);
    const lines = a.store.notebooks.read(ref())?.history ?? [];
    expect(lines.some((l) => l.kind === 'rules')).toBe(false);
  });

  it('the rules cannot be saved at a Close press: nothing closes, its reason shows, the card comes back', async () => {
    const a = app();
    await ready(a);
    const write = vi.spyOn(a.store.notebooks, 'write').mockImplementationOnce(() => {
      throw new Error('disk full');
    });
    await press(a, 'Close ticket');
    expect(write).toHaveBeenCalled();
    expect(texts(a, 'error').at(-1)).toBe(
      'The rules to keep could not be saved, so the ticket was not closed: disk full',
    );
    expect(closes()).toEqual([]);
    expect(openCard(a)?.card).toBe('pushed');
  });

  it('a disk write fails at a rules press: its reason shows, and the card comes back', async () => {
    const a = app();
    await ready(a);
    await a.closeTicket(ref());
    const write = vi.spyOn(a.store.notebooks, 'write').mockImplementationOnce(() => {
      throw new Error('disk full');
    });
    await press(a, 'Keep');
    expect(write).toHaveBeenCalled();
    expect(texts(a, 'error').some((t) => t.includes('disk full'))).toBe(true);
    expect(labels(a)).toEqual(['Keep', 'Drop', 'Keep all', 'Drop all']);
    expect(openCard(a)?.text).not.toContain('— kept');
  });

  it('the rules cannot be read again at the last press: nothing closes, and Close comes back', async () => {
    const a = app();
    await ready(a);
    await a.closeTicket(ref());
    await press(a, 'Keep');
    fake.fail('rules-to-keep', 'the rules file broke');
    await press(a, 'Drop');
    expect(texts(a, 'error').at(-1)).toBe(
      'The rules to keep could not be read. Press Close again.',
    );
    expect(closes()).toEqual([]);
    expect(openCard(a)?.card).toBe('pushed');
  });

  it('a button of an older rules card: no answer is added, and the card that fits stays', async () => {
    const a = app();
    await ready(a);
    await a.closeTicket(ref());
    const first = openCard(a);
    const drop = first?.actions?.find((x) => x.label === 'Drop');
    if (!first || !drop) throw new Error('no first rules card');
    await press(a, 'Keep');
    await a.press(ref(), first, drop);
    expect(openCard(a)?.card).toMatch(/^keep:[0-9a-f]{8}:k$/);
    expect(openCard(a)?.text).toContain('never log request bodies — kept');
    expect(openCard(a)?.text).not.toContain('— dropped');
    expect(closes()).toEqual([]);
  });

  it('a rules press in a window that does not keep the chats: a plain line, and no answer', async () => {
    const leader = app(() => true);
    await ready(leader);
    await leader.closeTicket(ref());
    const second = app(() => false);
    await ready(second);
    await press(second, 'Keep');
    expect(texts(second, 'error').at(-1)).toBe(
      'The rules to keep are answered in your other VS Code window, which keeps this chat. Close it there.',
    );
    await leader.refresh(project);
    expect(labels(leader)).toEqual(['Keep', 'Drop', 'Keep all', 'Drop all']);
    expect(openCard(leader)?.text).not.toContain('— kept');
    expect(closes()).toEqual([]);
  });

  it('201 rules: Keep all goes through the panel and keeps every one', async () => {
    const many = Array.from({ length: 201 }, (_, i) => ({
      id: `r${i}`,
      text: `rule ${i}`,
      from: 'agent',
    }));
    fake.answer('rules-to-keep', many);
    const a = app();
    await ready(a);
    await a.closeTicket(ref());
    const all = openCard(a)?.actions?.find((x) => x.label === 'Keep all');
    const msg = { type: 'keep-rules', project, thread: T, value: all?.value };
    expect(ToHostSchema.safeParse(msg).success).toBe(true);
    await press(a, 'Keep all');
    expect(closes()).toEqual([{ id: T, rules: { keep: many.map((r) => r.id), drop: [] } }]);
  });

  it('the panel can send only a value Elaia made', () => {
    const ok = (value: string) =>
      ToHostSchema.safeParse({ type: 'keep-rules', project, thread: T, value }).success;
    expect(ok('0123abcd:kd')).toBe(true);
    expect(ok('0123abcd:kx')).toBe(false);
    expect(ok('--all:k')).toBe(false);
  });
});
