import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/server/app';
import { MAIN_CHAT, chatKey, type ChatRef } from '@/shared';
import { createStore } from '@/server/store/saved';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

// Chat turns go to one claude per chat that stays open, as long as nothing it was started with
// changes. These are the hard cases of that, seen from the app.

const T = makeTicket().id;
const SESSION = '1e0376de-5fc4-4e2e-afa9-cdf0da31174e';
const COST = 0.19348350000000003;
const ANSWER = 'agent: It says hello from file "a".';
const WORDS = '/faketool:build T — wait for the result before you reply';
const TURN = fileURLToPath(new URL('../../fixtures/claude/turn.jsonl', import.meta.url));
const building = { builder: 'running', working: true, stage: 'building' } as const;
const png = {
  name: 'shot.png',
  mediaType: 'image/png' as const,
  data: Buffer.from('fake png').toString('base64'),
};

let project: string;
let storeRoot: string;
let settings: Settings;
let fake: ReturnType<typeof fakePlugin>;
let claude: ReturnType<typeof fakeClaude>;
let leader: boolean;

// One VS Code window. Two of them in one test share the store, as real windows do.
const app = () =>
  createApp({
    store: withPlugin(createStore(storeRoot), fake.plugin),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    isLeader: () => leader,
    now: () => new Date().toISOString(),
  });
async function ready(): Promise<App> {
  const a = app();
  await a.addProject(project);
  await a.useTool(project, 'faketool');
  return a;
}
const main = (): ChatRef => ({ project, thread: MAIN_CHAT });
const ticket = (): ChatRef => ({ project, thread: T });
const shown = (a: App, ref: ChatRef) =>
  a.store.threads
    .read(ref)
    .filter((e) => e.shown)
    .map((e) => `${e.kind}: ${e.text}`);
// Call n's value for a flag, or null when it has none.
const flag = (n: number, name: string) => {
  const args = claude.calls()[n]?.args ?? [];
  const at = args.indexOf(name);
  return at < 0 ? null : (args[at + 1] ?? null);
};
const pid = (n: number) => claude.calls()[n]?.spawn ?? -1;
const alive = (p: number) => {
  try {
    process.kill(p, 0);
    return true;
  } catch {
    return false;
  }
};
const gone = (p: number) => vi.waitFor(() => expect(alive(p)).toBe(false), { timeout: 3_000 });
// A lock as another VS Code window leaves it once its turn ended: its own live pid.
function otherWindowRan(ref: ChatRef) {
  const dir = path.join(storeRoot, 'locks');
  mkdirSync(dir, { recursive: true });
  const name = `${createHash('sha1').update(chatKey(ref)).digest('hex')}.json`;
  const lock = { pid: process.ppid, at: Date.now(), endedAt: Date.now() };
  writeFileSync(path.join(dir, name), JSON.stringify(lock));
}

// A copy of the recorded turn whose session has another id.
function turnInSession(id: string): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'elaia-open-fixture-')), 'turn.jsonl');
  writeFileSync(file, readFileSync(TURN, 'utf8').replaceAll(SESSION, id));
  return file;
}

beforeEach(() => {
  leader = true;
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-open-project-')));
  storeRoot = mkdtempSync(path.join(tmpdir(), 'elaia-open-store-'));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('tickets', [makeTicket()]);
  fake.answer('build-prompt', WORDS);
  claude = fakeClaude('turn');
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
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('one open claude per chat', { timeout: 20_000 }, () => {
  it('HC1: two messages in one chat: one claude, two turns, both answers shown', async () => {
    const a = await ready();
    await a.send(main(), 'one');
    await a.send(main(), 'two');
    // The first one comes with the chat so far; the open claude needs only the new words.
    expect(claude.calls().map((c) => c.text?.split('\n').at(-1))).toEqual(['one', 'two']);
    expect(claude.calls()[1]?.text).toBe('two');
    expect(claude.spawns()).toHaveLength(1);
    expect(flag(0, '--resume')).toBeNull();
    expect(shown(a, main()).slice(-4)).toEqual(['you: one', ANSWER, 'you: two', ANSWER]);
  });

  it("HC2: each turn's cost is its own, not the open claude's running total", async () => {
    const a = await ready();
    await a.send(main(), 'one');
    await a.send(main(), 'two');
    expect(claude.spawns()).toHaveLength(1);
    const costs = a.store.usage.since('').map((r) => r.cost);
    expect(costs).toHaveLength(2);
    expect(costs[0]).toBeCloseTo(COST, 10);
    expect(costs[1]).toBeCloseTo(COST, 10);
  });

  it('HC3: Stop: "Stopped." only, its tokens kept, and the same claude answers next', async () => {
    const release = claude.hold();
    const a = await ready();
    // A held fake prints no first line, so the session is saved already, as a real init saves it.
    a.store.sessions.set(main(), project, SESSION);
    const one = a.send(main(), 'one');
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    a.stop(main());
    await one;
    expect(shown(a, main()).slice(-2)).toEqual(['you: one', 'progress: Stopped.']);
    expect(a.store.threads.read(main()).filter((e) => e.kind === 'error')).toEqual([]);
    // The interrupt's own result says what the stopped turn used.
    expect(a.store.tokens.read(project)[MAIN_CHAT]?.in).toBe(7);
    release();
    await a.send(main(), 'two');
    expect(claude.spawns()).toHaveLength(1);
    expect(shown(a, main()).at(-1)).toBe(ANSWER);
  });

  it('HC4: Stop, and no result in 5 s: "Stopped." once; the next message resumes in a new one', async () => {
    const release = claude.hold();
    process.env.FAKE_CLAUDE_DEAF_INTERRUPT = '1';
    const a = await ready();
    a.store.sessions.set(main(), project, SESSION);
    const one = a.send(main(), 'one');
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    a.stop(main());
    await vi.advanceTimersByTimeAsync(4_900);
    expect(alive(pid(0))).toBe(true);
    await vi.advanceTimersByTimeAsync(200);
    vi.useRealTimers();
    await one;
    await gone(pid(0));
    expect(shown(a, main()).filter((l) => l === 'progress: Stopped.')).toHaveLength(1);
    release();
    await a.send(main(), 'two');
    expect(pid(1)).not.toBe(pid(0));
    expect(flag(1, '--resume')).toBe(SESSION);
    expect(shown(a, main()).at(-1)).toBe(ANSWER);
  });

  it('a claude that cannot start at all: its error shows, and the chat goes on', async () => {
    const a = await ready();
    // A NUL byte in an argument: the start itself throws.
    a.store.efforts.set(main(), 'high\0');
    await a.send(main(), 'one');
    const said = shown(a, main()).at(-1) ?? '';
    expect(said).toMatch(/^error: claude exited with code none: .*null bytes/);
    expect(said).not.toContain('before initialization');
    a.store.efforts.set(main(), 'high');
    await a.send(main(), 'two');
    expect(shown(a, main()).at(-1)).toBe(ANSWER);
  });

  it('a later turn that fails on the open claude is an error, not a gone session', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'elaia-open-fixture-'));
    const file = path.join(dir, 'changing.jsonl');
    writeFileSync(file, readFileSync(TURN, 'utf8'));
    process.env.FAKE_CLAUDE_FIXTURE = file;
    const a = await ready();
    a.store.sessions.set(main(), project, SESSION);
    await a.send(main(), 'one');
    // The next answer is an error result with no session line, as a gone session gives.
    const gone = new URL('../../fixtures/claude/resume-fail.jsonl', import.meta.url);
    writeFileSync(file, readFileSync(gone, 'utf8'));
    await a.send(main(), 'two');
    expect(claude.spawns()).toHaveLength(1);
    expect(a.store.sessions.get(main(), project)).toBe(SESSION);
    expect(shown(a, main()).at(-1)).toMatch(/^error: /);
  });

  it('HC5: claude dies mid-turn: the error line as before; the next message starts a new one', async () => {
    const a = await ready();
    claude.fail();
    await a.send(main(), 'one');
    expect(shown(a, main()).at(-1)).toBe(
      'error: claude exited with code 1: fake claude: something broke',
    );
    delete process.env.FAKE_CLAUDE_FAIL;
    await a.send(main(), 'two');
    expect(claude.spawns()).toHaveLength(2);
    expect(shown(a, main()).at(-1)).toBe(ANSWER);
  });
});

describe('a changed setting starts a new claude on the same session', { timeout: 20_000 }, () => {
  it('HC6: an Allow press: the old one ends; a new one resumes, with the rule', async () => {
    const a = await ready();
    await a.send(main(), 'one');
    await a.allow(main(), 'Write');
    expect(claude.calls()).toHaveLength(2);
    expect(claude.calls()[1]?.text).toBe('Allowed Write. Please continue.');
    expect(pid(1)).not.toBe(pid(0));
    expect(flag(1, '--allowedTools')).toContain('Write');
    expect(flag(1, '--resume')).toBe(SESSION);
    await gone(pid(0));
  });

  it('HC7: a coder starts in the ticket: the old one ends; a new one resumes, read-only', async () => {
    const a = await ready();
    await a.send(ticket(), 'one');
    expect(claude.calls()[0]?.env.ELAIA_READ_ONLY).toBe('0');
    fake.answer('tickets', [makeTicket(building)]);
    await a.refresh(project);
    await a.send(ticket(), 'two');
    expect(pid(1)).not.toBe(pid(0));
    expect(claude.calls()[1]?.env.ELAIA_READ_ONLY).toBe('1');
    expect(flag(1, '--permission-mode')).toBe('default');
    expect(flag(1, '--resume')).toBe(SESSION);
    await gone(pid(0));
  });

  it.each([
    ['model', '--model', (a: App) => a.setModel(main(), 'haiku'), 'haiku'],
    ['effort', '--effort', (a: App) => a.store.efforts.set(main(), 'high'), 'high'],
  ])('HC8: a new %s: the old one ends; a new one resumes with it', async (_, name, pick, value) => {
    const a = await ready();
    await a.send(main(), 'one');
    pick(a);
    await a.send(main(), 'two');
    expect(pid(1)).not.toBe(pid(0));
    expect(flag(1, name)).toBe(value);
    expect(flag(1, '--resume')).toBe(SESSION);
    await gone(pid(0));
  });
});

describe('HC9: what ends the open claude', { timeout: 20_000 }, () => {
  it('Clear: it ends, and the next message starts a fresh one', async () => {
    const a = await ready();
    await a.send(main(), 'one');
    a.clearChat(main());
    await gone(pid(0));
    await a.send(main(), 'two');
    expect(pid(1)).not.toBe(pid(0));
    expect(flag(1, '--resume')).toBeNull();
  });

  it('a Clear in another window: ours ends; a fresh one starts and its session is saved', async () => {
    const a = await ready();
    await a.send(main(), 'one');
    const b = app();
    b.load();
    b.clearChat(main());
    expect(a.store.sessions.get(main(), project)).toBeNull();
    // A new claude answers in a new session; the old one would still say the old one.
    process.env.FAKE_CLAUDE_FIXTURE = turnInSession('2e0376de-5fc4-4e2e-afa9-cdf0da31174e');
    await a.send(main(), 'two');
    expect(pid(1)).not.toBe(pid(0));
    expect(flag(1, '--resume')).toBeNull();
    expect(a.store.sessions.get(main(), project)).toBe('2e0376de-5fc4-4e2e-afa9-cdf0da31174e');
    await gone(pid(0));
  });

  it('what a claude prints after it was closed never shows in the chat', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'elaia-open-late-'));
    const bin = path.join(dir, 'claude');
    writeFileSync(bin, LATE_CLAUDE);
    chmodSync(bin, 0o755);
    vi.stubEnv('LATE_DONE', path.join(dir, 'done'));
    settings = { ...settings, claudePath: bin };
    const a = await ready();
    await a.send(main(), 'one');
    expect(shown(a, main()).at(-1)).toBe('agent: first answer');
    a.clearChat(main());
    await vi.waitFor(() => expect(existsSync(path.join(dir, 'done'))).toBe(true));
    await new Promise((r) => setTimeout(r, 200));
    expect(a.store.threads.read(main()).map((e) => e.text)).not.toContain('LATE WORDS');
  });

  it('a saved session that is gone: it ends, and the retry starts a fresh one', async () => {
    claude.resumeFails(undefined, true);
    const a = await ready();
    a.store.sessions.set(main(), project, 'cleaned-away');
    await a.send(main(), 'one');
    expect(claude.calls()).toHaveLength(2);
    expect(flag(0, '--resume')).toBe('cleaned-away');
    expect(flag(1, '--resume')).toBeNull();
    expect(pid(1)).not.toBe(pid(0));
    await gone(pid(0));
    expect(shown(a, main()).at(-1)).toBe(ANSWER);
  });

  it('the ticket closes: its chat claude ends', async () => {
    const a = await ready();
    await a.send(ticket(), 'one');
    fake.answer('tickets', []);
    fake.answer('ticket', makeTicket({ stage: 'closed' }));
    await a.closeTicket(ticket());
    await gone(pid(0));
  });

  it.each([
    ['Cancel', (a: App) => a.cancelTicket(ticket()), true],
    ['Close in a window that does not lead', (a: App) => a.closeTicket(ticket()), false],
  ])('%s: the ticket chat claude ends', async (_, end, leads) => {
    leader = leads;
    const a = await ready();
    await a.send(ticket(), 'one');
    fake.answer('tickets', []);
    fake.answer('ticket', makeTicket({ stage: 'closed' }));
    await end(a);
    await gone(pid(0));
  });

  it('the project is removed: its chat claudes end', async () => {
    const a = await ready();
    await a.send(main(), 'one');
    await a.send(ticket(), 'two');
    a.removeProject(project);
    await gone(pid(0));
    await gone(pid(1));
  });

  it('the folder changes (the worktree now exists): a new one starts there', async () => {
    const a = await ready();
    await a.send(ticket(), 'one');
    expect(claude.calls()[0]?.cwd).toBe(project);
    const worktree = path.join(project, '.worktrees', T);
    mkdirSync(worktree, { recursive: true });
    fake.answer('tickets', [makeTicket({ worktree })]);
    await a.refresh(project);
    await a.send(ticket(), 'two');
    expect(claude.calls()[1]?.cwd).toBe(worktree);
    expect(pid(1)).not.toBe(pid(0));
    await gone(pid(0));
  });

  it('the command agent is chosen: it ends', async () => {
    const a = await ready();
    await a.send(main(), 'one');
    settings = { ...settings, agent: 'command', agentCommand: 'cat > /dev/null; echo hi' };
    await a.send(main(), 'two');
    await gone(pid(0));
    expect(shown(a, main()).at(-1)).toBe('agent: hi');
  });
});

describe('HC10: a one-shot turn on the same session', { timeout: 20_000 }, () => {
  // An open claude that takes a moment to exit: a one-shot that did not wait would overlap it.
  beforeEach(() => {
    process.env.FAKE_CLAUDE_EXIT_MS = '400';
  });

  it('a Build turn: the open claude has ended before the Build starts', async () => {
    const worktree = path.join(project, '.worktrees', T);
    mkdirSync(worktree, { recursive: true });
    fake.answer('tickets', [makeTicket({ stage: 'planned', worktree })]);
    const a = await ready();
    await a.send(ticket(), 'one');
    const build = a.startTicket(ticket(), T);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(2));
    expect(alive(pid(0))).toBe(false);
    expect(flag(1, '--resume')).toBe(SESSION);
    await build;
    // The Build's own claude ends with it: it never stays open for the chat.
    await gone(pid(1));
  });
});

describe('other windows, VS Code closing, and lines with no turn', { timeout: 20_000 }, () => {
  it('HC11: another window ran this chat since our last turn: ours ends, a new one resumes', async () => {
    const a = await ready();
    await a.send(ticket(), 'one');
    otherWindowRan(ticket());
    await a.send(ticket(), 'two');
    expect(claude.spawns()).toHaveLength(2);
    expect(flag(1, '--resume')).toBe(SESSION);
    await gone(pid(0));
    // Our own turn was the last one now: the same claude again.
    await a.send(ticket(), 'three');
    expect(claude.spawns()).toHaveLength(2);
  });

  it('HC14: VS Code closes: every open claude ends; a busy one is stopped first', async () => {
    const a = await ready();
    await a.send(main(), 'one');
    claude.hold();
    const busy = a.send(ticket(), 'two');
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(2));
    await a.dispose();
    await busy;
    expect(alive(pid(0))).toBe(false);
    expect(alive(pid(1))).toBe(false);
    expect(shown(a, ticket()).at(-1)).toBe('progress: Stopped.');
  });

  it('HC15: lines with no turn show as agent lines, their tokens count, and no "You" line', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'elaia-open-fixture-'));
    const later = [
      { type: 'assistant', message: { content: [{ type: 'text', text: 'The job is done.' }] } },
      { type: 'result', subtype: 'success', is_error: false, session_id: SESSION, ...usage(5) },
    ];
    const file = path.join(dir, 'later.jsonl');
    writeFileSync(
      file,
      readFileSync(TURN, 'utf8') + later.map((l) => `${JSON.stringify(l)}\n`).join(''),
    );
    process.env.FAKE_CLAUDE_FIXTURE = file;
    const a = await ready();
    await a.send(main(), 'one');
    await vi.waitFor(() => expect(a.store.usage.since('')).toHaveLength(2));
    expect(claude.spawns()).toHaveLength(1);
    expect(shown(a, main()).slice(-3)).toEqual(['you: one', ANSWER, 'agent: The job is done.']);
    expect(a.store.usage.since('')[1]?.cost).toBeCloseTo(0.05, 10);
    expect(a.store.tokens.read(project)[MAIN_CHAT]?.in).toBe(4 + 5);
  });

  it('HC19: photos go in the user line, on the open claude', async () => {
    const a = await ready();
    await a.send(main(), 'one');
    await a.send(main(), 'what is this?', [png]);
    expect(claude.spawns()).toHaveLength(1);
    expect(pid(1)).toBe(pid(0));
    const sent = JSON.parse(claude.calls()[1]?.stdin ?? '{}') as { message: { content: unknown } };
    expect(sent.message.content).toEqual([
      { type: 'text', text: 'what is this?' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png.data } },
    ]);
  });
});

describe('words you type while a turn runs', { timeout: 20_000 }, () => {
  const idea = (): ChatRef => ({ project, thread: '2026-10-13-new-idea' });
  const lastWords = (n: number) => claude.calls()[n]?.text?.split('\n').at(-1);
  const steered = () => claude.calls().filter((c) => c.steer);
  const settle = () => new Promise((r) => setTimeout(r, 200));
  // Each turn prints its first (init) line, then holds the rest, as a real claude that works.
  // `each`: every held turn waits for a release of its own.
  function heldAfterInit(each = false): () => void {
    const [init, ...rest] = readFileSync(TURN, 'utf8').split('\n');
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'elaia-open-fixture-')), 'turn.jsonl');
    writeFileSync(file, [init, '{"type":"fake_hold_here"}', ...rest].join('\n'));
    process.env.FAKE_CLAUDE_FIXTURE = file;
    return claude.hold(each);
  }
  // Claude has begun the first turn (its init line came) and still works on it.
  async function running(ref: ChatRef, each = false) {
    const release = heldAfterInit(each);
    const a = await ready();
    const one = a.send(ref, 'one');
    await vi.waitFor(() => expect(a.store.sessions.get(ref, project)).toBe(SESSION));
    return { a, one, release };
  }

  it('HC17: claude takes your words into its turn (a tool runs): one turn, one answer', async () => {
    claude.absorbSteers();
    const { a, one, release } = await running(main());
    await a.send(main(), 'two');
    await vi.waitFor(() => expect(claude.calls()[1]?.steer).toBe(true));
    expect(claude.calls()[1]?.text).toBe('two');
    expect(pid(1)).toBe(pid(0));
    expect(shown(a, main()).slice(-2)).toEqual(['you: one', 'you: two']);
    release();
    await one;
    expect(shown(a, main()).slice(-3)).toEqual(['you: one', 'you: two', ANSWER]);
    // No turn of its own after: nothing waited, so nothing more goes to claude.
    await settle();
    expect(claude.calls()).toHaveLength(2);
    expect(claude.spawns()).toHaveLength(1);
    expect(a.store.usage.since('')).toHaveLength(1);
  });

  it('HC17: claude answers your words as its own next turn: still one turn, until that answer', async () => {
    const { a, one, release } = await running(main(), true);
    let ended = false;
    void one.then(() => (ended = true));
    await a.send(main(), 'two');
    await vi.waitFor(() => expect(claude.calls()[1]?.steer).toBe(true));
    release();
    await vi.waitFor(() => expect(shown(a, main()).at(-1)).toBe(ANSWER));
    // Claude began its next turn for your words: the chat is still busy, and Stop still works.
    await new Promise((r) => setTimeout(r, 1_500));
    expect(ended).toBe(false);
    expect(a.store.usage.since('')).toHaveLength(1);
    release();
    await one;
    expect(shown(a, main()).slice(-4)).toEqual(['you: one', 'you: two', ANSWER, ANSWER]);
    expect(a.store.usage.since('')).toHaveLength(2);
    await settle();
    expect(claude.calls()).toHaveLength(2);
    expect(claude.spawns()).toHaveLength(1);
  });

  it('HC17: Stop with your words not answered yet: both are stopped; "Stopped." once', async () => {
    const { a, one, release } = await running(main());
    await a.send(main(), 'two');
    await vi.waitFor(() => expect(claude.calls()[1]?.steer).toBe(true));
    a.stop(main());
    await one;
    release();
    expect(shown(a, main()).slice(-3)).toEqual(['you: one', 'you: two', 'progress: Stopped.']);
    expect(a.store.threads.read(main()).filter((e) => e.kind === 'error')).toEqual([]);
    expect(alive(pid(0))).toBe(true);
    await a.send(main(), 'three');
    expect(claude.spawns()).toHaveLength(1);
    expect(shown(a, main()).at(-1)).toBe(ANSWER);
  });

  it('Allow pressed while a plain turn runs: it waits; the next claude has the rule', async () => {
    const { a, one, release } = await running(main());
    await a.allow(main(), 'Write');
    await settle();
    expect(claude.calls()).toHaveLength(1);
    release();
    await one;
    expect(steered()).toEqual([]);
    expect(lastWords(1)).toBe('Allowed Write. Please continue.');
    expect(flag(1, '--allowedTools')).toContain('Write');
    expect(pid(1)).not.toBe(pid(0));
  });

  it.each([
    [
      'No commit is picked',
      (a: App) => a.store.commits.set(main(), 'no-commit'),
      () => expect(flag(1, '--disallowedTools')).toContain('Bash(git commit:*)'),
    ],
    [
      'Ask is picked',
      () => void (settings = { ...settings, permissions: 'ask' }),
      () => expect(flag(1, '--permission-mode')).toBe('acceptEdits'),
    ],
    [
      'another model is picked',
      (a: App) => a.setModel(main(), 'haiku'),
      () => expect(flag(1, '--model')).toBe('haiku'),
    ],
  ])('%s while a plain turn runs: your words wait for a claude with it', async (_, change, has) => {
    const { a, one, release } = await running(main());
    change(a);
    await a.send(main(), 'two');
    await settle();
    expect(claude.calls()).toHaveLength(1);
    release();
    await one;
    expect(steered()).toEqual([]);
    expect(lastWords(1)).toBe('two');
    expect(pid(1)).not.toBe(pid(0));
    has();
  });

  it.each([
    ['Push', ticket, (a: App) => a.push(ticket())],
    ['Commit all now', main, (a: App) => a.commitNow(main())],
  ])('HC18: a %s turn runs: your words wait, then run as their own turn', async (_, ref, press) => {
    fake.answer('tickets', [makeTicket({ stage: 'ready' })]);
    fake.answer('push-prompt', '/faketool:push T');
    const release = heldAfterInit();
    const a = await ready();
    const pressed = press(a);
    await vi.waitFor(() => expect(a.store.sessions.get(ref(), project)).toBe(SESSION));
    await a.send(ref(), 'two');
    await settle();
    expect(claude.calls()).toHaveLength(1);
    expect(shown(a, ref()).at(-1)).toBe('you: two');
    release();
    await pressed;
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(2));
    expect(steered()).toEqual([]);
    expect(lastWords(1)).toBe('two');
    expect(shown(a, ref()).filter((l) => l === ANSWER)).toHaveLength(2);
  });

  it('claude has not begun the turn yet (no first line): your words wait their turn', async () => {
    const release = claude.hold();
    const a = await ready();
    const one = a.send(main(), 'one');
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    await a.send(main(), 'two');
    await settle();
    expect(claude.calls()).toHaveLength(1);
    release();
    await one;
    expect(steered()).toEqual([]);
    expect(lastWords(1)).toBe('two');
  });

  it('a turn you stopped takes no more words: yours wait, then run as their own turn', async () => {
    process.env.FAKE_CLAUDE_DEAF_INTERRUPT = '1';
    const { a, one, release } = await running(main());
    a.stop(main());
    await a.send(main(), 'two');
    await settle();
    expect(claude.calls()).toHaveLength(1);
    expect(shown(a, main()).at(-1)).toBe('you: two');
    release();
    await one;
    expect(steered()).toEqual([]);
    expect(lastWords(1)).toBe('two');
    expect(shown(a, main()).at(-1)).toBe(ANSWER);
  });

  it('HC19: a photo sent while a plain turn runs goes in as an image block', async () => {
    const { a, one, release } = await running(main());
    await a.send(main(), 'what is this?', [png]);
    await vi.waitFor(() => expect(claude.calls()[1]?.steer).toBe(true));
    const sent = JSON.parse(claude.calls()[1]?.stdin ?? '{}') as { message: { content: unknown } };
    expect(sent.message.content).toEqual([
      { type: 'text', text: 'what is this?' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png.data } },
    ]);
    const yours = a.store.threads.read(main()).filter((e) => e.kind === 'you');
    expect(yours.at(-1)?.images).toHaveLength(1);
    release();
    await one;
    expect(claude.calls()).toHaveLength(2);
  });

  it('another turn waits already: your words wait behind it, so the order holds', async () => {
    const { a, one, release } = await running(main());
    void a.commitNow(main());
    await a.send(main(), 'two');
    await settle();
    expect(claude.calls()).toHaveLength(1);
    release();
    await one;
    expect(steered()).toEqual([]);
    expect(lastWords(1)).toContain('Commit all the work');
    expect(lastWords(2)).toBe('two');
  });

  it.each([
    ['a skill command (it works only as the first words of a turn)', '/faketool:status'],
    ['an epic ask (its turn gets only the tools to write it)', 'write an epic for search'],
  ])('%s waits for its own turn', async (_, words) => {
    const { a, one, release } = await running(main());
    await a.send(main(), words);
    await settle();
    expect(claude.calls()).toHaveLength(1);
    release();
    await one;
    expect(steered()).toEqual([]);
    expect(lastWords(1)).toBe(words);
  });

  it("a choice button's words are not typed: they wait for their own turn", async () => {
    const { a, one, release } = await running(main());
    await a.send(main(), 'Yes', [], true);
    await settle();
    expect(claude.calls()).toHaveLength(1);
    release();
    await one;
    expect(steered()).toEqual([]);
    expect(lastWords(1)).toBe('Yes');
  });

  it('a coder starts while a turn runs: your words wait for a read-only turn', async () => {
    const { a, one, release } = await running(ticket());
    fake.answer('tickets', [makeTicket(building)]);
    await a.refresh(project);
    await a.send(ticket(), 'two');
    await settle();
    expect(claude.calls()).toHaveLength(1);
    release();
    await one;
    expect(steered()).toEqual([]);
    expect(claude.calls()[1]?.env.ELAIA_READ_ONLY).toBe('1');
  });

  it('a coder works the whole time: your words still go straight in', async () => {
    fake.answer('tickets', [makeTicket(building)]);
    const { a, one, release } = await running(ticket());
    await a.send(ticket(), 'two');
    await vi.waitFor(() => expect(claude.calls()[1]?.steer).toBe(true));
    release();
    await one;
    expect(claude.calls()).toHaveLength(2);
  });

  it('a ticket made in a turn you added words to: its planning gets all your words', async () => {
    const { a, one, release } = await running(main());
    await a.send(main(), 'add a new idea');
    await vi.waitFor(() => expect(claude.calls()[1]?.steer).toBe(true));
    const created = new Date(Date.now() + 60_000).toISOString();
    const made = { id: idea().thread, title: 'new idea', stage: 'planning' as const, created };
    const blank = { started: false, specPath: null, planPath: null } as const;
    fake.answer('tickets', [makeTicket(), makeTicket({ ...made, ...blank })]);
    release();
    await one;
    await vi.waitFor(() => expect(fake.calls().some((c) => c.tool === 'plan-prompt')).toBe(true));
    const asked = fake.calls().find((c) => c.tool === 'plan-prompt');
    expect(JSON.stringify(asked?.args)).toContain('one');
    expect(JSON.stringify(asked?.args)).toContain('add a new idea');
    // Its planning turn ends here, not in the next test.
    await vi.waitFor(() => expect(shown(a, idea())).toContain(ANSWER));
  });
});

// A result line's usage and cost, as claude prints them.
function usage(input: number) {
  return {
    total_cost_usd: 0.05,
    usage: {
      input_tokens: input,
      output_tokens: 1,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    },
  };
}

// A claude that answers each message, and still prints a line after its input ends.
const LATE_CLAUDE = `#!/usr/bin/env node
const { appendFileSync } = require('node:fs');
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const rl = require('node:readline').createInterface({ input: process.stdin });
rl.on('line', () => {
  out({ type: 'system', subtype: 'init', session_id: 'late-1', model: 'x', slash_commands: [] });
  out({ type: 'assistant', message: { content: [{ type: 'text', text: 'first answer' }] } });
  out({ type: 'result', subtype: 'success', is_error: false, session_id: 'late-1' });
});
rl.on('close', () => {
  out({ type: 'assistant', message: { content: [{ type: 'text', text: 'LATE WORDS' }] } });
  appendFileSync(process.env.LATE_DONE, 'done');
  setTimeout(() => process.exit(0), 50);
});
`;
