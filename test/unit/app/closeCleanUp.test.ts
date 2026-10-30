import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App, type Settings } from '@/app';
import { readThread } from '@/memory';
import { cardLine, PROJECT_THREAD, threadKey, type ThreadRef, type ToWebview } from '@/shared';
import { createStore, projectKey } from '@/store';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

const T = '2026-10-13-add-csv-export';
const OTHER = '2026-10-14-total-with-vat';
const png = {
  name: 'a.png',
  mediaType: 'image/png' as const,
  data: Buffer.from('png').toString('base64'),
};
let project: string;
let worktree: string;
let store: ReturnType<typeof createStore>;
let settings: Settings;
let fake: ReturnType<typeof fakePlugin>;
let made: App[] = [];
let posts: ToWebview[] = [];

const app = (isLeader = () => true) => {
  const a = createApp({
    store: withPlugin(store, fake.plugin),
    settings: () => settings,
    post: (m) => void posts.push(m),
    notify: () => undefined,
    isLeader,
    now: () => new Date().toISOString(),
  });
  made.push(a);
  return a;
};
const ref = (thread = T): ThreadRef => ({ project, thread });
// The tool shows it working: no card, so your words go straight to the chat.
const pushed = () => makeTicket({ id: T, stage: 'pushed', worktree, branch: 'b', working: true });
const other = () => makeTicket({ id: OTHER, stage: 'pushed', working: true });
const repoChat = () => path.join(project, '.elaia', 'chats', `${T}.jsonl`);
async function ready(a: App) {
  await a.addProject(project);
  await a.useTool(project, 'faketool');
}
// A ticket chat with what a real one leaves on this machine: one agent turn (its session and
// run log), a photo, your picks, seen, an Inspect record, and its notebook.
async function used(a: App, thread = T) {
  await a.send(ref(thread), 'hello');
  store.uploads.save(ref(thread), [png]);
  store.models.set(ref(thread), 'opus');
  store.efforts.set(ref(thread), 'high');
  store.commits.set(ref(thread), 'no-commit');
  store.seen.mark([ref(thread)], '2026-10-29T10:00:00Z');
  store.inspect.update(ref(thread), () => ({ on: false }));
}
// Your Close, and the tool closes it: the ticket leaves its list.
async function pressClose(a: App) {
  fake.answer('tickets', []);
  fake.answer('ticket', makeTicket({ id: T, stage: 'closed' }));
  await a.closeTicket(ref());
}
// What Elaia keeps for the chat on this machine, by name: true while it is still there.
function left(thread = T) {
  const r = ref(thread);
  return {
    notebook: store.notebooks.read(r) !== null,
    chat: existsSync(store.threads.file(r)),
    runs: existsSync(store.runs.dir(r)),
    photos: existsSync(path.join(store.root, 'uploads', projectKey(project), thread)),
    session: (store.sessions.get(r, worktree) ?? store.sessions.get(r, project)) !== null,
    model: store.models.get(r) !== null,
    effort: store.efforts.get(r) !== null,
    commit: store.commits.get(r) !== null,
    seen: store.seen.get(r) !== null,
    inspect: existsSync(path.join(store.root, 'inspect', projectKey(project), `${thread}.json`)),
  };
}
const KEYS = [
  'notebook',
  'chat',
  'runs',
  'photos',
  'session',
  'model',
  'effort',
  'commit',
  'seen',
  'inspect',
];
const THERE = Object.fromEntries(KEYS.map((k) => [k, true]));
const GONE = Object.fromEntries(KEYS.map((k) => [k, false]));
const mainTexts = () => store.threads.read(ref(PROJECT_THREAD)).map((e) => e.text);
// The line when Elaia's own copies could not all be removed.
const stays = () =>
  `"add csv export" is closed. Elaia could not remove all its own copies of its chat. They only take disk space: nothing else is needed.`;
// The tree's dots in the newest snapshot this window posted.
const dots = () =>
  posts.flatMap((m) => (m.type === 'snapshot' ? [m.snapshot.attention] : [])).at(-1) ?? {};

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-clean-project-')));
  worktree = path.join(project, '.worktrees', T);
  mkdirSync(worktree, { recursive: true });
  store = createStore(mkdtempSync(path.join(tmpdir(), 'elaia-clean-store-')));
  posts = [];
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('tickets', [pushed()]);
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

describe('Close cleans up', { timeout: 20_000 }, () => {
  it("your Close: the chat goes into the repo first, then Elaia's own leftovers go", async () => {
    const a = app();
    await ready(a);
    await used(a);
    expect(left()).toEqual(THERE);
    await pressClose(a);
    const saved = readFileSync(repoChat(), 'utf8');
    expect(saved).toContain('hello');
    expect(saved).toContain('Ticket closed');
    expect(left()).toEqual(GONE);
    // recall reads the repo copy now.
    const chat = readThread(store, { path: project, docsDir: null }, T);
    expect(chat.some((e) => e.text === 'hello')).toBe(true);
  });

  it("keeps handoff notes, usage, token counts, the tool's own files and other chats", async () => {
    fake.answer('tickets', [pushed(), other()]);
    const a = app();
    await ready(a);
    await used(a);
    await used(a, OTHER);
    const kept = [
      path.join(project, '.faketool', 'tickets', T, 'state.json'),
      path.join(project, 'docs', 'faketool', T, 'plan.md'),
      path.join(project, '.elaia', 'handoffs', T, '1.md'),
    ];
    for (const f of kept) {
      mkdirSync(path.dirname(f), { recursive: true });
      writeFileSync(f, 'x');
    }
    fake.answer('tickets', [other()]);
    fake.answer('ticket', makeTicket({ id: T, stage: 'closed' }));
    await a.closeTicket(ref());
    for (const f of [...kept, repoChat()]) expect(existsSync(f)).toBe(true);
    expect(store.usage.since('').some((r) => r.thread === T)).toBe(true);
    expect(store.tokens.read(project)[T]).toBeDefined();
    expect(left(OTHER)).toEqual(THERE);
  });

  it('a Try again card in the main chat for this ticket goes', async () => {
    const a = app();
    await ready(a);
    const retry = { kind: 'start' as const, label: 'Try again', value: T };
    const line = { at: '2026-10-29T10:00:00Z', kind: 'error' as const, shown: true };
    store.threads.append(ref(PROJECT_THREAD), [
      { ...line, text: 'No coder agent is set.', source: 'chat', actions: [retry] },
    ]);
    await pressClose(a);
    expect(cardLine(store.threads.read(ref(PROJECT_THREAD))).open).toBe(-1);
  });

  it('the tool refuses: nothing goes, and its reason shows (passes before too: a guard)', async () => {
    const a = app();
    await ready(a);
    await used(a);
    fake.fail('close', 'the pull request is still open');
    await a.closeTicket(ref());
    expect(left()).toEqual(THERE);
    const errors = store.threads.read(ref()).filter((e) => e.kind === 'error');
    expect(errors.some((e) => e.text.includes('the pull request is still open'))).toBe(true);
  });

  it('the tool says OK but still lists the ticket: nothing goes (passes before too)', async () => {
    const a = app();
    await ready(a);
    await used(a);
    await a.closeTicket(ref());
    expect(left()).toEqual(THERE);
  });

  it('the chat cannot be written into the repo: nothing goes, and the main chat says so', async () => {
    const a = app();
    await ready(a);
    await used(a);
    // A symlink where .elaia goes: Elaia never writes through one.
    rmSync(path.join(project, '.elaia'), { recursive: true, force: true });
    symlinkSync(mkdtempSync(path.join(tmpdir(), 'elaia-elsewhere-')), path.join(project, '.elaia'));
    await pressClose(a);
    // The tracker already marked the notebook closed; the rest is all still there.
    expect({ ...left(), notebook: true }).toEqual(THERE);
    expect(mainTexts()).toContain(
      '"add csv export" is closed. Its chat could not be written into the repo, so Elaia kept its own copy.',
    );
  });

  it('a close outside Elaia (a terminal): nothing goes (passes before too)', async () => {
    const a = app();
    await ready(a);
    await used(a);
    fake.answer('tickets', []);
    fake.answer('ticket', makeTicket({ id: T, stage: 'closed' }));
    await a.refresh(project);
    expect({ ...left(), notebook: true }).toEqual(THERE);
  });

  it('Cancel removes nothing (passes before too)', async () => {
    const a = app();
    await ready(a);
    await used(a);
    fake.answer('tickets', []);
    fake.answer('ticket', makeTicket({ id: T, stage: 'cancelled' }));
    await a.cancelTicket(ref());
    expect({ ...left(), notebook: true }).toEqual(THERE);
  });

  it('pressed in a window that is not the leader: it closes, and nothing goes', async () => {
    const leader = app(() => true);
    await ready(leader);
    await used(leader);
    const second = app(() => false);
    await ready(second);
    await pressClose(second);
    expect(fake.calls().some((c) => c.tool === 'close')).toBe(true);
    expect(left()).toEqual(THERE);
  });

  it('after the clean-up, later refreshes write nothing back', async () => {
    const a = app();
    await ready(a);
    await used(a);
    await pressClose(a);
    expect(left()).toEqual(GONE);
    await a.refresh(project);
    await a.refresh(project);
    expect(left()).toEqual(GONE);
  });

  it('a message of that ticket held for Trust never runs after the close', async () => {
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
    // Another window pressed Trust: this one still holds the message.
    store.trusted.set(project, hash);
    await pressClose(a);
    await a.trust(project, hash);
    expect(claude.calls()).toHaveLength(0);
  });

  it('a removal fails once: it is tried once more, and everything goes', async () => {
    const a = app();
    await ready(a);
    await used(a);
    // The notebook and photos already went when the run logs fail.
    const remove = store.runs.remove;
    let failed = false;
    store.runs.remove = (r) => {
      if (failed) return remove(r);
      failed = true;
      throw new Error('EBUSY: resource busy or locked');
    };
    await pressClose(a);
    expect(failed).toBe(true);
    expect(left()).toEqual(GONE);
    expect(mainTexts().some((t) => t.includes('EBUSY') || t.includes('could not'))).toBe(false);
  });

  it('a removal keeps failing: the close stands, and the main chat says so in plain words', async () => {
    const a = app();
    await ready(a);
    await used(a);
    store.runs.remove = () => {
      throw new Error('EBUSY: resource busy or locked');
    };
    await expect(pressClose(a)).resolves.toBeUndefined();
    expect(readFileSync(repoChat(), 'utf8')).toContain('Ticket closed');
    expect(left().runs).toBe(true);
    expect(mainTexts()).toContain(stays());
    const all = [...mainTexts(), ...store.threads.read(ref()).map((e) => e.text)];
    expect(all.some((t) => t.includes('EBUSY') || t.includes('was not closed'))).toBe(false);
    // The line is no card, and the closed ticket gets no dot.
    const line = store.threads.read(ref(PROJECT_THREAD)).find((e) => e.text === stays());
    expect(line?.actions ?? []).toEqual([]);
    expect(dots()[threadKey(ref())]).toBeUndefined();
  });

  it('the card drop fails on disk: the close stands, and the main chat says so', async () => {
    const a = app();
    await ready(a);
    await used(a);
    const list = store.threads.list;
    // Only the clean-up's card drop reads the chat list from here.
    store.threads.list = (p) => {
      if (new Error().stack?.includes('dropTicketCards')) throw new Error('EIO: i/o error');
      return list(p);
    };
    await expect(pressClose(a)).resolves.toBeUndefined();
    expect(mainTexts()).toContain(stays());
    const all = [...mainTexts(), ...store.threads.read(ref()).map((e) => e.text)];
    expect(all.some((t) => t.includes('EIO') || t.includes('was not closed'))).toBe(false);
  });
});
