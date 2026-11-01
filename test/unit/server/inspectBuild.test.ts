import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/server/app';
import { cardLine, type InspectView, type ChatLine, type ChatRef, type ToWebview } from '@/shared';
import { createStore } from '@/server/store/saved';
import { FAKE_CLAUDE, FORK_SESSION, fakeClaude, type FakeCall } from '../../support/fakeClaude';
import { git } from '../../support/gitRepo';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

// Inspect while the ticket's own chat builds: Pause, the coder's words, Inspect's own session.

const T = '2026-10-13-add-csv-export';
const WORDS = '/faketool:build T — wait for the result before you reply';
let project: string;
let worktree: string;
let store: ReturnType<typeof createStore>;
let settings: Settings;
let claude: ReturnType<typeof fakeClaude>;
let fake: ReturnType<typeof fakePlugin>;
let views: InspectView[];
let made: App[] = [];

const app = () => {
  const a = createApp({
    store: withPlugin(store, fake.plugin),
    settings: () => settings,
    post: (m: ToWebview) => {
      if (m.type === 'inspect') views.push(m.view);
    },
    notify: () => undefined,
    isLeader: () => true,
    now: () => new Date().toISOString(),
  });
  made.push(a);
  return a;
};
const ref = (): ChatRef => ({ project, thread: T });
const lines = (a: App, kind: ChatLine['kind']) =>
  a.store.threads
    .read(ref())
    .filter((e) => e.kind === kind)
    .map((e) => e.text);
// The ticket chat's cards in line, the open one first.
const inLine = (a: App) => {
  const all = a.store.threads.read(ref());
  const { open, waiting } = cardLine(all);
  return open < 0 ? [] : [open, ...waiting].map((i) => all[i]!);
};
const started = () => makeTicket({ id: T, started: true, stage: 'building', worktree });
const NO_HELPER =
  "Pause works only while the coder runs as this chat's own helper, and it does not now. A coder " +
  'that runs inside one command stops only when that command ends.';
const ANOTHER_WINDOW = 'This chat is answering in another VS Code window. Wait for it there.';
// The button names of each card in line.
const labels = (a: App) => inLine(a).map((e) => e.actions?.map((x) => x.label));

// The pause hook a turn got in its --settings: the command Claude runs before each tool call.
const pauseHook = (call: FakeCall) => {
  const settings = JSON.parse(call.args[call.args.indexOf('--settings') + 1] ?? '{}') as {
    hooks: { PreToolUse: { matcher: string; hooks: { command: string }[] }[] };
  };
  return settings.hooks.PreToolUse.find((h) => h.matcher === '*')?.hooks[0]?.command ?? 'exit 9';
};

async function ready(a: App, inspect = true) {
  await a.addProject(project);
  await a.useTool(project, 'faketool');
  if (inspect) await a.inspect(ref(), true);
}

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-inspect-project-')));
  worktree = path.join(project, '.worktrees', T);
  mkdirSync(worktree, { recursive: true });
  store = createStore(mkdtempSync(path.join(tmpdir(), 'elaia-inspect-store-')));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('tickets', [started()]);
  fake.answer('build-prompt', WORDS);
  claude = fakeClaude('turn');
  views = [];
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

// No turn of one test may start in the next one.
afterEach(() => {
  for (const a of made) a.dispose();
  made = [];
});

describe("Pause, on the chat's own Build turn", { timeout: 20_000 }, () => {
  it('only the Build turn names the pause file; Pause writes it, Next takes it away', async () => {
    const a = app();
    await ready(a);
    const file = a.store.inspect.pauseFile(ref());
    claude.buildWithCoder();
    const release = claude.hold();
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    expect(claude.calls()[0]?.env.ELAIA_PAUSE_FILE).toBe(file);
    // The chat started its coder: Pause turns on.
    await vi.waitFor(() => expect(views.at(-1)).toMatchObject({ working: true, canPause: true }));
    await a.inspectControl(ref(), 'pause');
    expect(existsSync(file)).toBe(true);
    expect(views.at(-1)).toMatchObject({ working: true, paused: true });
    await a.inspectControl(ref(), 'next');
    expect(existsSync(file)).toBe(false);
    expect(a.store.inspect.get(ref()).nextPause).toBe(true);
    release();
    await build;
    // The Build ended: nothing of its pause is left, and a plain message names no pause file.
    expect(a.store.inspect.get(ref()).nextPause).toBe(false);
    expect(views.at(-1)).toMatchObject({ working: false, canPause: false });
    await a.send(ref(), 'thanks');
    const plain = claude.calls().find((c) => c.stdin.includes('thanks'));
    expect(plain?.env.ELAIA_PAUSE_FILE).toBe('');
  });

  it('Pause with no Build running: one plain line, and nothing waits', async () => {
    const a = app();
    await ready(a);
    await a.inspectControl(ref(), 'pause');
    expect(existsSync(a.store.inspect.pauseFile(ref()))).toBe(false);
    expect(lines(a, 'error').at(-1)).toBe(
      'No build is running in this chat, so there is nothing to pause or go on.',
    );
  });

  it('a pause left from before never holds a new Build: the Build turn takes it away first', async () => {
    const a = app();
    await ready(a);
    a.store.inspect.setPause(ref(), true);
    const release = claude.hold();
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    expect(a.store.inspect.paused(ref())).toBe(false);
    release();
    await build;
  });

  it("another window took the chat before the Build turn: that window's pause stays, no working shows", async () => {
    const a = app();
    await ready(a);
    a.store.inspect.setPause(ref(), true);
    // Your press takes the chat; then another VS Code window takes it before the Build turn.
    const take = a.store.locks.take.bind(a.store.locks);
    vi.spyOn(a.store.locks, 'take').mockImplementationOnce(take).mockReturnValue(false);
    await a.startTicket(ref(), T);
    expect(claude.calls()).toHaveLength(0);
    expect(lines(a, 'error').at(-1)).toBe(
      'This chat is answering in another VS Code window. Wait for it there.',
    );
    expect(a.store.inspect.paused(ref())).toBe(true);
    expect(views.at(-1)?.working).toBe(false);
  });

  it('Stop while paused: the pause goes with the turn, and no card shows', async () => {
    const a = app();
    await ready(a);
    claude.buildWithCoder();
    // Never released: only Stop ends this Build.
    claude.hold();
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(views.at(-1)?.canPause).toBe(true));
    await a.inspectControl(ref(), 'pause');
    expect(a.store.inspect.paused(ref())).toBe(true);
    a.store.inspect.update(ref(), () => ({ nextPause: true }));
    a.stop(ref());
    await build;
    expect(a.store.inspect.paused(ref())).toBe(false);
    expect(a.store.inspect.get(ref()).nextPause).toBe(false);
    expect(views.at(-1)).toMatchObject({ working: false, canPause: false, paused: false });
    expect(inLine(a)).toEqual([]);
  });

  it('the coder runs inside one command (the chat started no helper): Pause is off and says why', async () => {
    const a = app();
    await ready(a);
    const release = claude.hold();
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    expect(views.at(-1)).toMatchObject({ working: true, canPause: false });
    await a.inspectControl(ref(), 'pause');
    expect(a.store.inspect.paused(ref())).toBe(false);
    expect(lines(a, 'error').at(-1)).toBe(NO_HELPER);
    // Continue still lets go of a pause, if one was set before the coder's helper ended.
    await a.inspectControl(ref(), 'continue');
    expect(lines(a, 'progress').at(-1)).toBe('Going on…');
    release();
    await build;
  });

  it('pause typed while the coder runs inside one command: one plain line, and no agent starts', async () => {
    const a = app();
    await ready(a);
    const release = claude.hold();
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    // The page sends a typed "pause" as the Pause press.
    await a.inspectControl(ref(), 'pause');
    expect(lines(a, 'error').at(-1)).toBe(NO_HELPER);
    expect(claude.calls()).toHaveLength(1);
    release();
    await build;
    expect(claude.calls()).toHaveLength(1);
    expect(lines(a, 'you')).not.toContain('pause');
  });

  it('Inspect off while paused: the pause goes, and the held call goes on', async () => {
    const a = app();
    await ready(a);
    claude.buildWithCoder();
    const release = claude.hold();
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(views.at(-1)?.canPause).toBe(true));
    await a.inspectControl(ref(), 'pause');
    a.store.inspect.update(ref(), () => ({ nextPause: true }));
    // The Build's next tool call: Claude runs this hook first, and it waits while paused.
    const call = claude.calls()[0]!;
    const hook = spawn('sh', ['-c', pauseHook(call)], { env: { ...process.env, ...call.env } });
    const ended = new Promise<number | null>((resolve) => hook.on('close', resolve));
    try {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      expect(hook.exitCode).toBeNull();
      await a.inspect(ref(), false);
      expect(a.store.inspect.paused(ref())).toBe(false);
      expect(a.store.inspect.get(ref()).nextPause).toBe(false);
      expect(await ended).toBe(0);
    } finally {
      // A failed check must not leave the hook waiting.
      hook.kill();
    }
    release();
    await build;
  });

  it('a Build refused by another window: the turn waiting after it runs as no Build', async () => {
    const a = app();
    await ready(a);
    const release = claude.hold();
    const first = a.send(ref(), 'hello');
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    // The Build waits behind that turn, and your next message behind the Build.
    await a.startTicket(ref(), T);
    await a.send(ref(), 'and after');
    // Another VS Code window takes the chat just before the Build turn.
    vi.spyOn(a.store.locks, 'take').mockReturnValueOnce(false);
    claude.slow(2_000);
    release();
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(2));
    expect(claude.calls()[1]?.stdin).toContain('and after');
    expect(lines(a, 'error')).toContain(ANOTHER_WINDOW);
    // While that turn runs, no Build shows.
    a.showInspect(ref());
    expect(views.at(-1)?.working).toBe(false);
    await first;
  });
});

// One stream-json line, as the chat's raw log keeps it. `parent`: the coder's lines have one.
const streamLine = (text: string, parent: string | null) =>
  JSON.stringify({
    type: 'assistant',
    parent_tool_use_id: parent,
    message: { content: [{ type: 'text', text }] },
  });

describe("Inspect's notes hear the coder from the chat's own stream", { timeout: 20_000 }, () => {
  it('a note gets what the coder did since Inspect went on, and not the chat itself', async () => {
    const a = app();
    await ready(a, false);
    a.store.runs.appendChat(ref(), [streamLine('BEFORE-INSPECT', 'toolu_A')]);
    await a.inspect(ref(), true);
    a.store.runs.appendChat(ref(), [
      streamLine('MAIN-SAYS', null),
      streamLine('I check the amount first.', 'toolu_A'),
    ]);
    a.store.inspect.update(ref(), () => ({
      moments: [
        { n: 1, at: 'x', label: 'First change in a.ts', files: [{ path: 'a.ts', lines: [] }] },
      ],
    }));
    a.inspectRetry(ref());
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    const prompt = claude.calls()[0]!.stdin;
    expect(prompt).toContain('What the coder said:\nI check the amount first.');
    expect(prompt).not.toContain('BEFORE-INSPECT');
    expect(prompt).not.toContain('MAIN-SAYS');
  });
});

const CHAT_SESSION = 'c4a7c4a7-0000-4000-8000-000000000001';
const ANSWER = 'It says hello from file "a".';
// A changed file Inspect knows, so a question on it is taken.
const changed = (a: App) =>
  a.store.inspect.update(ref(), () => ({
    moments: [
      { n: 1, at: 'x', label: 'First change in a.ts', files: [{ path: 'a.ts', lines: [] }] },
    ],
  }));

describe("Inspect's own session", { timeout: 20_000 }, () => {
  it('a question while the Build runs: answered at once, in a copy of the chat, read-only, never paused', async () => {
    const a = app();
    await ready(a);
    a.store.sessions.set(ref(), worktree, CHAT_SESSION);
    changed(a);
    const release = claude.holdBuilds();
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    await a.inspectComment(ref(), { file: 'a.ts', line: 1, text: 'why here?' });
    const own = claude.calls()[1]!;
    expect(own.args).toEqual(expect.arrayContaining(['--resume', CHAT_SESSION, '--fork-session']));
    expect(own.cwd).toBe(worktree);
    expect(own.env.ELAIA_READ_ONLY).toBe('1');
    expect(own.env.ELAIA_PAUSE_FILE).toBe('');
    expect(a.store.inspect.get(ref()).comments.at(-1)?.answer).toBe(ANSWER);
    // The chat keeps its own session; Inspect keeps its copy.
    expect(a.store.sessions.get(ref(), worktree)).toBe(CHAT_SESSION);
    expect(a.store.inspect.get(ref()).session).toEqual({ id: FORK_SESSION, folder: worktree });
    release();
    await build;
  });

  it('the next question goes on in that copy', async () => {
    const a = app();
    await ready(a);
    changed(a);
    a.store.inspect.update(ref(), () => ({ session: { id: 'own-1', folder: worktree } }));
    await a.inspectComment(ref(), { file: 'a.ts', line: 2, text: 'and this?' });
    const args = claude.calls()[0]!.args;
    expect(args).toEqual(expect.arrayContaining(['--resume', 'own-1']));
    expect(args).not.toContain('--fork-session');
  });

  it('no chat session in this folder yet: a fresh session', async () => {
    const a = app();
    await ready(a);
    changed(a);
    await a.inspectComment(ref(), { file: 'a.ts', line: 1, text: 'why?' });
    const args = claude.calls()[0]!.args;
    expect(args).not.toContain('--resume');
    expect(args).not.toContain('--fork-session');
  });

  it('its copy is gone: no error line, and the same turn copies the chat again at once', async () => {
    const a = app();
    await ready(a);
    changed(a);
    a.store.sessions.set(ref(), worktree, CHAT_SESSION);
    a.store.inspect.update(ref(), () => ({ session: { id: 'own-1', folder: worktree } }));
    claude.resumeFails('own-1');
    const errors = lines(a, 'error').length;
    await a.inspectComment(ref(), { file: 'a.ts', line: 1, text: 'why?' });
    expect(claude.calls()).toHaveLength(2);
    expect(claude.calls()[0]?.args).toEqual(expect.arrayContaining(['--resume', 'own-1']));
    expect(claude.calls()[1]?.args).toEqual(
      expect.arrayContaining(['--resume', CHAT_SESSION, '--fork-session']),
    );
    expect(a.store.inspect.get(ref()).comments.at(-1)?.answer).toBe(ANSWER);
    expect(a.store.inspect.get(ref()).session).toEqual({ id: FORK_SESSION, folder: worktree });
    expect(lines(a, 'error')).toHaveLength(errors);
  });

  it("its copy and the chat's session are both gone: one more try, then an error line", async () => {
    const a = app();
    await ready(a);
    changed(a);
    a.store.sessions.set(ref(), worktree, CHAT_SESSION);
    a.store.inspect.update(ref(), () => ({ session: { id: 'own-1', folder: worktree } }));
    claude.resumeFails();
    const errors = lines(a, 'error').length;
    await a.inspectComment(ref(), { file: 'a.ts', line: 1, text: 'why?' });
    expect(claude.calls()).toHaveLength(2);
    expect(a.store.inspect.get(ref()).comments.at(-1)?.answer).toBeUndefined();
    expect(lines(a, 'error')).toHaveLength(errors + 1);
  });

  it('typed while the Build runs, with Inspect on: Inspect answers now', async () => {
    const a = app();
    await ready(a);
    const release = claude.holdBuilds();
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    await a.send(ref(), 'why a map?');
    expect(claude.calls()).toHaveLength(2);
    expect(claude.calls()[1]?.stdin).toBe('why a map?');
    expect(claude.calls()[1]?.env.ELAIA_READ_ONLY).toBe('1');
    expect(lines(a, 'you').filter((t) => t === 'why a map?')).toHaveLength(1);
    expect(lines(a, 'agent')).toContain(ANSWER);
    release();
    await build;
  });

  it('with Inspect off, typed words wait for the Build, as before', async () => {
    const a = app();
    await ready(a, false);
    const release = claude.holdBuilds();
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    await a.send(ref(), 'why a map?');
    expect(claude.calls()).toHaveLength(1);
    release();
    await build;
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(2));
    expect(claude.calls()[1]?.args).not.toContain('--fork-session');
  });

  it('close typed while the Build runs is still the step, never a question for Inspect', async () => {
    const a = app();
    await ready(a);
    const release = claude.holdBuilds();
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    await a.send(ref(), 'close');
    expect(lines(a, 'error').at(-1)).toContain('The build is still running');
    expect(claude.calls()).toHaveLength(1);
    release();
    await build;
  });

  it('Next: the next key moment pauses the Continue', async () => {
    git(worktree, 'init', '-q', '-b', 'main');
    writeFileSync(path.join(worktree, 'a.ts'), 'export const a = 1;\n');
    git(worktree, 'add', '.');
    git(worktree, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'init');
    const a = app();
    await ready(a);
    // Inspect's first look: where its moments start.
    await vi.waitFor(() => expect(a.store.inspect.get(ref()).head).not.toBe(''), {
      timeout: 10_000,
    });
    // The Build's chat has started its coder: only then can a moment pause it.
    claude.buildWithCoder();
    const release = claude.holdBuilds();
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(views.at(-1)?.canPause).toBe(true));
    await a.inspectControl(ref(), 'next');
    writeFileSync(path.join(worktree, 'fresh.ts'), 'export const fresh = 2;\n');
    await vi.waitFor(() => expect(a.store.inspect.paused(ref())).toBe(true), { timeout: 10_000 });
    expect(a.store.inspect.get(ref()).nextPause).toBe(false);
    release();
    await build;
    expect(a.store.inspect.paused(ref())).toBe(false);
  });

  it('VS Code closing stops an Inspect turn that runs', async () => {
    const a = app();
    await ready(a);
    changed(a);
    claude.hang();
    const asking = a.inspectComment(ref(), { file: 'a.ts', line: 1, text: 'why?' });
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    a.dispose();
    made = made.filter((x) => x !== a);
    await asking;
    expect(a.store.inspect.get(ref()).comments.at(-1)?.answer).toBeUndefined();
  });

  it('the read-only note: Inspect hears a coder works only while the Build runs', async () => {
    const a = app();
    await ready(a);
    changed(a);
    const release = claude.holdBuilds();
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    await a.inspectComment(ref(), { file: 'a.ts', line: 1, text: 'why here?' });
    const first = readFileSync(a.store.live.inspectFile(ref()), 'utf8');
    release();
    await build;
    await a.inspectComment(ref(), { file: 'a.ts', line: 2, text: 'and now?' });
    const own = claude.calls().filter((c) => c.env.ELAIA_READ_ONLY === '1');
    expect(own).toHaveLength(2);
    expect(own.every((c) => c.env.ELAIA_LIVE_FILE === a.store.live.inspectFile(ref()))).toBe(true);
    expect(first).toMatch(/coder is working/);
    // The file now holds the ticket's live lines, but no longer the coder note.
    const last = readFileSync(a.store.live.inspectFile(ref()), 'utf8');
    expect(last).toMatch(/Elaia, live:/);
    expect(last).not.toMatch(/coder is working/);
  });

  it("Inspect's agent cannot be made: the error shows, and a note offers Try again", async () => {
    const a = app();
    await ready(a);
    changed(a);
    fake.fail('ticket-rules', 'rules broke');
    await a.inspectComment(ref(), { file: 'a.ts', line: 1, text: 'why?' });
    expect(lines(a, 'error').at(-1)).toContain('rules broke');
    a.inspectRetry(ref());
    await vi.waitFor(() =>
      expect(lines(a, 'error').at(-1)).toBe("Inspect couldn't explain this moment."),
    );
    expect(lines(a, 'error').filter((t) => t.includes('rules broke'))).toHaveLength(2);
    expect(claude.calls()).toHaveLength(0);
  });

  it('claude crashes with no result line: an error line shows', async () => {
    const a = app();
    await ready(a);
    changed(a);
    claude.fail();
    await a.inspectComment(ref(), { file: 'a.ts', line: 1, text: 'why?' });
    // A fresh session that fails is no lost copy: no second try.
    expect(claude.calls()).toHaveLength(1);
    expect(lines(a, 'error').at(-1)).toContain('something broke');
    expect(a.store.inspect.get(ref()).comments.at(-1)?.answer).toBeUndefined();
  });

  it('claude is not found: an error line says how to fix it', async () => {
    const a = app();
    await ready(a);
    changed(a);
    settings = { ...settings, claudePath: path.join(project, 'no-such-claude') };
    await a.inspectComment(ref(), { file: 'a.ts', line: 1, text: 'why?' });
    expect(lines(a, 'error').at(-1)).toContain('was not found');
  });

  it('typed while an earlier Inspect turn runs: your line shows at once', async () => {
    const a = app();
    await ready(a);
    changed(a);
    const release = claude.holdBuilds();
    const build = a.startTicket(ref(), T);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    claude.slow(2_000);
    const asking = a.inspectComment(ref(), { file: 'a.ts', line: 1, text: 'why here?' });
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(2));
    const sending = a.send(ref(), 'why a map?');
    await vi.waitFor(() => expect(lines(a, 'you')).toContain('why a map?'));
    // The earlier Inspect turn has not answered yet.
    expect(a.store.inspect.get(ref()).comments.at(-1)?.answer).toBeUndefined();
    await Promise.all([asking, sending]);
    expect(claude.calls()).toHaveLength(3);
    expect(lines(a, 'you').filter((t) => t === 'why a map?')).toHaveLength(1);
    release();
    await build;
  });

  it('Inspect switched off stops its own turn', async () => {
    const a = app();
    await ready(a);
    changed(a);
    claude.hang();
    const asking = a.inspectComment(ref(), { file: 'a.ts', line: 1, text: 'why?' });
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    await a.inspect(ref(), false);
    await asking;
    expect(a.store.inspect.get(ref()).comments.at(-1)?.answer).toBeUndefined();
    // Under the line: no answer came, so it no longer says Inspect is answering.
    expect(a.store.inspect.get(ref()).comments.at(-1)?.noAnswer).toBe(true);
  });

  it('a question whose turn fails: the page shows it got no answer', async () => {
    const a = app();
    await ready(a);
    changed(a);
    claude.fail();
    await a.inspectComment(ref(), { file: 'a.ts', line: 1, text: 'why?' });
    expect(a.store.inspect.get(ref()).comments.at(-1)).toMatchObject({ noAnswer: true });
    expect(views.at(-1)?.comments.at(-1)).toMatchObject({ text: 'why?', noAnswer: true });
  });

  it("Close stops this chat's Inspect turn, and none starts while the ticket closes", async () => {
    const a = app();
    await ready(a);
    changed(a);
    claude.hang();
    const asking = a.inspectComment(ref(), { file: 'a.ts', line: 1, text: 'why?' });
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    fake.slow('close', 1_000);
    const closing = a.closeTicket(ref());
    await vi.waitFor(() => expect(fake.calls().some((c) => c.tool === 'close')).toBe(true));
    await asking;
    await a.inspectComment(ref(), { file: 'a.ts', line: 2, text: 'and this?' });
    expect(claude.calls()).toHaveLength(1);
    await closing;
  });

  // The note's Try again cards in the chat.
  const retryCards = (a: App) =>
    a.store.threads.read(ref()).filter((e) => e.actions?.some((x) => x.kind === 'inspect-retry'));

  it('a note you stop by switching Inspect off: no Try again card, no Stopped line', async () => {
    const a = app();
    await ready(a);
    changed(a);
    claude.hang();
    a.inspectRetry(ref());
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    await a.inspect(ref(), false);
    // Inspect's turns go in order: this one (refused, Inspect is off) ends after the stopped note.
    await a.inspectComment(ref(), { file: 'a.ts', line: 1, text: 'why?' });
    expect(retryCards(a)).toEqual([]);
    expect(lines(a, 'progress')).not.toContain('Stopped.');
  });

  it('a note stopped by Close: no Try again card, no Stopped line', async () => {
    const a = app();
    await ready(a);
    changed(a);
    claude.hang();
    a.inspectRetry(ref());
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    fake.slow('close', 1_000);
    const closing = a.closeTicket(ref());
    await vi.waitFor(() => expect(fake.calls().some((c) => c.tool === 'close')).toBe(true));
    // Inspect's turns go in order: this one (refused while the ticket closes) ends after the note.
    await a.inspectComment(ref(), { file: 'a.ts', line: 1, text: 'why?' });
    await closing;
    expect(retryCards(a)).toEqual([]);
    expect(lines(a, 'progress')).not.toContain('Stopped.');
  });

  it('a note that hits the five-minute cap: Stopped, and Try again', async () => {
    const a = app();
    await ready(a);
    changed(a);
    claude.hang();
    const timers = vi.spyOn(globalThis, 'setTimeout');
    a.inspectRetry(ref());
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    const cap = timers.mock.calls.find((c) => c[1] === 5 * 60_000)?.[0] as unknown as () => void;
    timers.mockRestore();
    // The cap's own timer, run now instead of in five minutes.
    cap();
    await vi.waitFor(() => expect(retryCards(a)).toHaveLength(1));
    expect(lines(a, 'progress')).toContain('Stopped.');
  });

  // A failed note's Try again is open; the ticket got ready meanwhile, so its card waits behind.
  async function retryInFront(a: App) {
    fake.answer('tickets', [makeTicket({ id: T, started: true, worktree, working: true })]);
    await ready(a);
    changed(a);
    claude.fail();
    a.inspectRetry(ref());
    await vi.waitFor(() => expect(labels(a)).toEqual([['Try again']]));
    fake.answer('tickets', [makeTicket({ id: T, started: true, stage: 'ready', worktree })]);
    await a.refresh(project);
    expect(labels(a)).toEqual([['Try again']]);
  }

  it("Inspect off: a failed note's Try again goes, and the card behind it shows", async () => {
    const a = app();
    await retryInFront(a);
    await a.inspect(ref(), false);
    expect(labels(a)).toEqual([['Create the PR']]);
  });

  it('Try again with nothing left to note: the card goes, and the card behind it shows', async () => {
    const a = app();
    await retryInFront(a);
    // Another window wrote the note meanwhile.
    a.store.inspect.update(ref(), (now) => ({
      moments: now.moments.map((m) => ({ ...m, note: 'Step 1: it adds the export.' })),
    }));
    a.inspectRetry(ref());
    await vi.waitFor(() => expect(labels(a)).toEqual([['Create the PR']]));
    expect(claude.calls()).toHaveLength(1);
  });

  it('Try again writes the note: the card goes, and the card behind it shows', async () => {
    const a = app();
    await retryInFront(a);
    // Claude answers again.
    delete process.env.FAKE_CLAUDE_FAIL;
    a.inspectRetry(ref());
    await vi.waitFor(() => expect(a.store.inspect.get(ref()).moments[0]?.note).toBe(ANSWER));
    expect(labels(a)).toEqual([['Create the PR']]);
  });

  it('a turn waiting behind another does not start once Inspect is off', async () => {
    const a = app();
    await ready(a);
    changed(a);
    claude.hang();
    const first = a.inspectComment(ref(), { file: 'a.ts', line: 1, text: 'why?' });
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    const second = a.inspectComment(ref(), { file: 'a.ts', line: 2, text: 'and this?' });
    await a.inspect(ref(), false);
    await Promise.all([first, second]);
    expect(claude.calls()).toHaveLength(1);
  });

  it('a tool refused in an Inspect turn gives no Allow card', async () => {
    // The recorded turn without its tool calls, and with a refused command.
    const [init, , , said, result] = readFileSync(
      new URL('../../fixtures/claude/turn.jsonl', import.meta.url),
      'utf8',
    ).split('\n');
    const refused = [{ tool_name: 'Bash', tool_input: { command: 'npm test' } }];
    const end = { ...JSON.parse(result!), permission_denials: refused };
    const fixture = path.join(
      mkdtempSync(path.join(tmpdir(), 'elaia-inspect-deny-')),
      'deny.jsonl',
    );
    writeFileSync(fixture, [init, said, JSON.stringify(end)].join('\n') + '\n');
    process.env.FAKE_CLAUDE_FIXTURE = fixture;
    const a = app();
    await ready(a);
    changed(a);
    await a.inspectComment(ref(), { file: 'a.ts', line: 1, text: 'why?' });
    expect(a.store.inspect.get(ref()).comments.at(-1)?.answer).toBe(ANSWER);
    const cards = a.store.threads
      .read(ref())
      .filter((e) => e.actions?.some((x) => x.kind === 'allow'));
    expect(cards).toEqual([]);
  });
});
