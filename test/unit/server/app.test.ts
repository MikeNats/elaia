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
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '@/server/app';
import type { Settings } from '@/server/store/settings';
import { createStore } from '@/server/store/saved';
import type { ToClient } from '@/shared';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

let project: string;
let posted: ToClient[];
let notified: string[];
let fake: ReturnType<typeof fakePlugin>;
let settings: Settings;
let clock: string;

function app() {
  // Each app keeps the lists of its own test: a background refresh may outlive its test.
  const myPosts = posted;
  const myNotes = notified;
  return createApp({
    store: withPlugin(
      createStore(mkdtempSync(path.join(tmpdir(), 'elaia-app-store-'))),
      fake.plugin,
    ),
    settings: () => settings,
    post: (m) => myPosts.push(m),
    notify: (text) => myNotes.push(text),
    now: () => clock,
  });
}

const lastSnapshot = () => posted.filter((m) => m.type === 'snapshot').at(-1);
// What you see in a thread: shown entries only.
const threadTexts = (a: ReturnType<typeof app>, thread: string) =>
  a.store.threads
    .read({ project, thread })
    .filter((e) => e.shown)
    .map((e) => e.text);

// A background run that ended, as the plugin reports it.
const run = (role: string, log: string, exitCode: number) => ({
  role,
  key: `${role}-1700000000000`,
  startedAt: '1700000000000',
  log,
  exitCode,
});
// A ticket whose coder works now.
const building = { builder: 'running', working: true, stage: 'building' } as const;

beforeEach(() => {
  clock = '2026-10-13T10:00:00Z';
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-app-project-')));
  posted = [];
  notified = [];
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('tickets', [makeTicket()]);
  settings = {
    plugins: [],
    claudePath: FAKE_CLAUDE,
    allowedTools: [],
  };
});

describe('app', { timeout: 30_000 }, () => {
  it('adds a project, lists its tickets and opens each ticket thread', async () => {
    fake.answer('tickets', [makeTicket(building)]);
    const a = app();
    await a.addProject(project);
    const snap = lastSnapshot();
    expect(snap?.type === 'snapshot' && snap.snapshot.projects[0]?.tickets[0]?.id).toBe(
      '2026-10-13-add-csv-export',
    );
    // Status lines go to the right panel: the chat stays quiet.
    expect(threadTexts(a, '2026-10-13-add-csv-export')).toEqual([]);
  });

  it('takes the tickets in quietly: no "Ticket found" in every chat', async () => {
    fake.answer('tickets', [makeTicket(building)]);
    const a = app();
    await a.addProject(project);
    expect(threadTexts(a, '2026-10-13-add-csv-export')).toEqual([]);
    // From now on it tracks as usual.
    fake.answer('tickets', [makeTicket({ ...building, commits: ['task 1'] })]);
    await a.refresh(project);
    // The chat keeps no status lines now: the right panel reads the ticket itself.
    expect(a.store.threads.read({ project, thread: '2026-10-13-add-csv-export' })).toEqual([]);
  });

  it('notices a finished run by its exit code and shows its summary', async () => {
    const a = app();
    await a.addProject(project);
    const log = path.join(project, 'coder.log');
    writeFileSync(log, '{"type":"result","result":"All tasks done."}\n');
    fake.answer('runs', {
      '2026-10-13-add-csv-export': [run('build', log, 0)],
    });
    await a.refresh(project);
    const entries = a.store.threads.read({ project, thread: '2026-10-13-add-csv-export' });
    expect(entries).toContainEqual(
      expect.objectContaining({ text: 'Build done: 0 commits.', shown: true }),
    );
  });

  it('shows the same run line once when two runs end alike', async () => {
    const a = app();
    await a.addProject(project);
    const log = path.join(project, 'qa.log');
    writeFileSync(log, '{"type":"result","result":"done"}\n');
    const ticket = makeTicket();
    fake.answer('tickets', [ticket]);
    const second = { ...run('qa', log, 0), key: 'qa-1700000000001' };
    fake.answer('runs', { [ticket.id]: [run('qa', log, 0), second] });
    await a.refresh(project);
    const shown = a.store.threads
      .read({ project, thread: ticket.id })
      .filter((e) => e.shown && e.text === 'QA finished.');
    expect(shown).toHaveLength(1);
  });

  it('keeps a failed run as a finding', async () => {
    const a = app();
    await a.addProject(project);
    const log = path.join(project, 'coder.log');
    writeFileSync(log, 'crashed early\n');
    fake.answer('runs', { '2026-10-13-add-csv-export': [run('build', log, 1)] });
    await a.refresh(project);
    const entries = a.store.threads.read({ project, thread: '2026-10-13-add-csv-export' });
    expect(entries).toContainEqual(
      expect.objectContaining({
        kind: 'finding',
        text: 'Build stopped with an error (exit 1).',
      }),
    );
  });

  it('still shows a finished run when another run cannot be read', async () => {
    const a = app();
    await a.addProject(project);
    // The coder's log is gone: copying it throws, like a log the tool just deleted at close.
    const gone = path.join(project, 'gone.log');
    const log = path.join(project, 'tester.log');
    writeFileSync(log, '{"type":"result","result":"No findings."}\n');
    fake.answer('runs', {
      '2026-10-13-add-csv-export': [run('build', gone, 0), run('qa', log, 0)],
    });
    await a.refresh(project);
    const entries = a.store.threads.read({ project, thread: '2026-10-13-add-csv-export' });
    expect(entries).toContainEqual(expect.objectContaining({ text: 'QA finished.', shown: true }));
    expect(entries.filter((e) => e.kind === 'error')).toEqual([]);
  });

  it('does not ring for old tickets on the first look, and writes no needs-you line', async () => {
    fake.answer('tickets', [makeTicket({ waitsForYou: 'checks failed' })]);
    const a = app();
    await a.addProject(project);
    expect(notified).toEqual([]);
    const entries = a.store.threads.read({ project, thread: '2026-10-13-add-csv-export' });
    expect(entries.some((e) => e.kind === 'needs-you')).toBe(false);
    expect(entries.some((e) => e.card?.startsWith('build-again'))).toBe(false);
  });

  it("writes the shown thread into the repo's .elaia/ (ignored by git) when the ticket closes", async () => {
    const a = app();
    await a.addProject(project);
    fake.answer('tickets', []);
    await a.refresh(project);
    expect(readFileSync(path.join(project, '.elaia', '.gitignore'), 'utf8')).toContain('*');
    const file = path.join(project, '.elaia', 'chats', '2026-10-13-add-csv-export.jsonl');
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, 'utf8')).toContain('Ticket closed');
  });

  it('chats in the project folder and keeps the session', async () => {
    const claude = fakeClaude('turn');
    const a = app();
    await a.addProject(project);
    await a.send({ project, thread: 'project' }, 'hello');
    expect(claude.calls()[0]?.cwd).toBe(project);
    expect(threadTexts(a, 'project').slice(-2)).toEqual(['hello', 'It says hello from file "a".']);
  });

  it('chats in the worktree once it exists, with the ticket as context', async () => {
    const claude = fakeClaude('turn');
    const worktree = path.join(project, '.worktrees', 'x');
    mkdirSync(worktree, { recursive: true });
    fake.answer('tickets', [makeTicket({ worktree, ...building })]);
    const a = app();
    await a.addProject(project);
    await a.send({ project, thread: '2026-10-13-add-csv-export' }, 'how far?');
    const [call] = claude.calls();
    expect(call?.cwd).toBe(worktree);
    expect(call?.text).toContain('continuing ticket 2026-10-13-add-csv-export');
    // A coder is building: edits are blocked by the read-only hook, and the tool list stays the same.
    expect(existsSync((call?.env.ELAIA_LIVE_FILE ?? '').replace(/\.txt$/, '.read-only'))).toBe(
      true,
    );
    const denied = call?.args[call.args.indexOf('--disallowedTools') + 1]?.split(',') ?? [];
    expect(denied).not.toEqual(expect.arrayContaining(['Edit']));
    expect(denied).not.toEqual(expect.arrayContaining(['Write']));
    expect(readFileSync(call?.env.ELAIA_LIVE_FILE ?? '', 'utf8')).toMatch(/coder is working/);
  });

  it('a coder that starts gives the ticket chat a fresh session, with the thread handed over', async () => {
    const claude = fakeClaude('turn');
    const worktree = path.join(project, '.worktrees', 'x');
    mkdirSync(worktree, { recursive: true });
    const ref = { project, thread: '2026-10-13-add-csv-export' };
    fake.answer('tickets', [makeTicket({ worktree, stage: 'building' })]);
    const a = app();
    await a.addProject(project);
    a.store.threads.append(ref, [
      { at: 'x', kind: 'agent', text: 'Earlier answer.', shown: true, source: 'chat' },
    ]);
    a.store.sessions.set(ref, worktree, 'big-old-chat');
    fake.answer('tickets', [makeTicket({ worktree, ...building })]);
    await a.refresh(project);
    await a.send(ref, 'how far?');
    await a.send(ref, 'and now?');
    const [first, second] = claude.calls();
    expect(first?.args).not.toContain('big-old-chat');
    expect(first?.text).toContain('[Agent] Earlier answer.');
    // Once: the next turn goes on in the fresh session, so nothing is handed over again.
    expect(second?.text).toBe('and now?');
  });

  it('starts a fresh session with the thread when the saved one is gone', async () => {
    const claude = fakeClaude('turn');
    claude.resumeFails();
    const a = app();
    await a.addProject(project);
    const ref = { project, thread: 'project' };
    a.store.threads.append(ref, [
      { at: 'x', kind: 'agent', text: 'Earlier answer.', shown: true, source: 'chat' },
    ]);
    a.store.sessions.set(ref, project, 'cleaned-away');
    await a.send(ref, 'hello again');
    const calls = claude.calls();
    expect(calls).toHaveLength(2);
    expect(calls[0]?.args.join(' ')).toContain('--resume cleaned-away');
    expect(calls[1]?.args).not.toContain('--resume');
    expect(calls[1]?.text).toContain('[Agent] Earlier answer.');
    expect(calls[1]?.text?.match(/hello again/g)).toHaveLength(1);
    expect(threadTexts(a, 'project').filter((t) => t === 'hello again')).toHaveLength(1);
    expect(threadTexts(a, 'project')).toContain('It says hello from file "a".');
  });

  it('only reads while the coder works: its lock blocks writes in the project', async () => {
    const claude = fakeClaude('turn');
    fake.answer('tickets', [makeTicket(building)]);
    const outside = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-app-outside-')));
    const tries = [path.join(project, 'note.txt'), path.join(outside, 'note.txt')];
    vi.stubEnv('FAKE_CLAUDE_TRY_WRITE', JSON.stringify(tries));
    const a = app();
    await a.addProject(project);
    await a.send({ project, thread: '2026-10-13-add-csv-export' }, 'status?');
    vi.unstubAllEnvs();
    const args = claude.calls()[0]?.args ?? [];
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('bypassPermissions');
    const blocked = process.platform === 'linux' ? 'EROFS' : 'EPERM';
    expect(claude.calls()[0]?.wrote).toEqual({ [tries[0]!]: blocked, [tries[1]!]: 'ok' });
    // A read-only turn also blocks git commit, even with No commit off.
    const live = a.store.live.file({ project, thread: '2026-10-13-add-csv-export' });
    expect(existsSync(live.replace(/\.txt$/, '.no-commit'))).toBe(true);
  });

  // A ticket the main chat could have made: open, no spec, nothing said in its own chat.
  const newIdea = (created?: string) =>
    makeTicket({
      id: '2026-10-13-new-idea',
      title: 'new idea',
      summary: 'brainstorming',
      stage: 'planning',
      started: false,
      specPath: null,
      planPath: null,
      ...(created ? { created } : {}),
    });
  const handedOff = '"new idea" goes on in its own chat: its questions, spec and plan come there.';

  it('plans a ticket made during a main-chat turn in its own chat', async () => {
    fakeClaude('turn');
    const a = app();
    await a.addProject(project);
    fake.answer('tickets', [newIdea('2026-10-13T10:00:05Z')]);
    await a.send({ project, thread: 'project' }, 'add a new idea');
    expect(threadTexts(a, 'project')).toContain(handedOff);
    // The planning prompt comes from the plugin, a moment later.
    await vi.waitFor(() =>
      expect(threadTexts(a, '2026-10-13-new-idea')).toContain('Plan this ticket with me'),
    );
    // Wait for the planning turn's answer, so it does not run on into the next test.
    await vi.waitFor(() =>
      expect(threadTexts(a, '2026-10-13-new-idea')).toContain('It says hello from file "a".'),
    );
  });

  it('a ticket made while the tickets could not be read: its chat starts on the next refresh', async () => {
    fakeClaude('turn');
    const a = app();
    await a.addProject(project);
    fake.fail('tickets', 'the plugin is still starting');
    await a.send({ project, thread: 'project' }, 'add a new idea');
    expect(threadTexts(a, 'project')).not.toContain(handedOff);
    fake.answer('tickets', [newIdea('2026-10-13T10:00:05Z')]);
    rmSync(path.join(fake.dir, 'tickets.error'));
    await a.refresh(project);
    expect(threadTexts(a, 'project')).toContain(handedOff);
    await vi.waitFor(() =>
      expect(threadTexts(a, '2026-10-13-new-idea')).toContain('It says hello from file "a".'),
    );
  });

  it('your first line in a ticket chat that was never planned starts its planning', async () => {
    fakeClaude('turn');
    fake.answer('tickets', [newIdea('2026-10-13T09:00:00Z')]);
    const a = app();
    await a.addProject(project);
    await a.send({ project, thread: '2026-10-13-new-idea' }, 'make it say goodbye');
    await vi.waitFor(() => expect(fake.calls().some((c) => c.tool === 'plan-prompt')).toBe(true));
    expect(threadTexts(a, '2026-10-13-new-idea')).toContain('make it say goodbye');
    await vi.waitFor(() =>
      expect(threadTexts(a, '2026-10-13-new-idea')).toContain('It says hello from file "a".'),
    );
  });

  it('leaves a ticket made before the main-chat turn where it is', async () => {
    fakeClaude('turn');
    fake.answer('tickets', [newIdea('2026-10-13T09:00:00Z')]);
    const a = app();
    await a.addProject(project);
    await a.send({ project, thread: 'project' }, 'hi');
    expect(threadTexts(a, 'project')).not.toContain(handedOff);
    expect(posted).not.toContainEqual({
      type: 'focus',
      ref: { project, thread: '2026-10-13-new-idea' },
    });
  });

  it('leaves a ticket with no created time where it is', async () => {
    fakeClaude('turn');
    const a = app();
    await a.addProject(project);
    fake.answer('tickets', [newIdea()]);
    await a.send({ project, thread: 'project' }, 'hi');
    expect(threadTexts(a, 'project')).not.toContain(handedOff);
  });

  it("briefs the new ticket with the turn's own line, not one typed while it ran", async () => {
    const claude = fakeClaude('turn');
    const release = claude.hold();
    const a = app();
    await a.addProject(project);
    fake.answer('tickets', [newIdea('2026-10-13T10:00:05Z')]);
    const main = { project, thread: 'project' };
    const first = a.send(main, 'add a new idea');
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(1));
    // The next turn starts after the ticket was made, so the ticket is not that turn's.
    clock = '2026-10-13T10:00:10Z';
    await a.send(main, 'and make it blue');
    release();
    await first;
    // The plugin writes the planning prompt from the brief Elaia gives it.
    const planning = () => fake.calls().find((c) => c.tool === 'plan-prompt');
    await vi.waitFor(() => expect(planning()).toBeDefined());
    expect(planning()?.args.ticket).toMatchObject({
      id: '2026-10-13-new-idea',
      brief: 'add a new idea',
    });
    // Wait for the planning turn, so it does not run on into the next test.
    await vi.waitFor(() =>
      expect(claude.calls().some((c) => (c.text ?? '').includes('Plan it.'))).toBe(true),
    );
  });
});
