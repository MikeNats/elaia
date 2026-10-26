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
import { createApp, type Settings } from '@/app';
import { createStore, projectKey } from '@/store';
import type { ToWebview } from '@/shared';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

let project: string;
let posted: ToWebview[];
let notified: string[];
let fake: ReturnType<typeof fakePlugin>;
let settings: Settings;
let leader: boolean;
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
    isLeader: () => leader,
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
const run = (role: string, log: string, exitCode: number, lastWords: string | null) => ({
  role,
  key: `${role}-1700000000000`,
  startedAt: '1700000000000',
  log,
  exitCode,
  lastWords,
});
// A ticket whose coder works now.
const building = { builder: 'running', working: true, stage: 'building' } as const;

beforeEach(() => {
  clock = '2026-10-13T10:00:00Z';
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-app-project-')));
  posted = [];
  notified = [];
  leader = true;
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('tickets', [makeTicket()]);
  settings = {
    plugins: [],
    platform: 'claude',
    agent: 'claude',
    claudePath: FAKE_CLAUDE,
    agentCommand: '',
    permissionMode: 'acceptEdits',
    allowedTools: [],
    autoAdvance: true,
  };
});

describe('app', { timeout: 30_000 }, () => {
  it('adds a project, lists its tickets and opens each ticket thread', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    const snap = lastSnapshot();
    expect(snap?.type === 'snapshot' && snap.snapshot.projects[0]?.tickets[0]?.id).toBe(
      '2026-10-13-add-csv-export',
    );
    // Status lines go to the right panel: the chat stays quiet.
    expect(threadTexts(a, '2026-10-13-add-csv-export')).toEqual([]);
  });

  it('after an update, takes the tickets in quietly: no "Ticket found" in every chat', async () => {
    const a = app();
    const old = path.join(a.store.root, 'views', `${projectKey(project)}.json`);
    mkdirSync(path.dirname(old), { recursive: true });
    writeFileSync(
      old,
      '{"2026-10-13-add-csv-export": {"position": "planned"}, "2026-10-12-gone": {"position": "x"}}\n',
    );
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    expect(threadTexts(a, '2026-10-13-add-csv-export')).toEqual([]);
    // One closed while Elaia was being updated: that one is said.
    expect(threadTexts(a, '2026-10-12-gone')).toEqual(['Ticket closed']);
    expect(existsSync(old)).toBe(false);
    // From now on it tracks as usual.
    fake.answer('tickets', [makeTicket({ commits: ['task 1'] })]);
    await a.refresh(project);
    // A commit is a status line: saved, but not shown in the chat.
    expect(threadTexts(a, '2026-10-13-add-csv-export')).toEqual([]);
    expect(a.store.threads.read({ project, thread: '2026-10-13-add-csv-export' })).toContainEqual(
      expect.objectContaining({ text: 'Commit: task 1', shown: false }),
    );
  });

  it("shows the tool's setup question as one card, and sends your answer back", async () => {
    const bare = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-bare-')));
    fake.answer('detect', { installed: false });
    const choices = [
      { id: 'yes', label: 'Set up' },
      { id: 'skip', label: 'Skip' },
    ];
    fake.answer('setup-next', {
      said: [],
      step: { kind: 'ask', id: 'start', text: '**Set up?**', choices },
    });
    fake.answer('setup-answer', { said: ['Fake installed.'], step: { kind: 'done' } });
    const a = app();
    await a.addProject(bare);
    await a.useTool(bare, 'faketool');
    const main = { project: bare, thread: 'project' };
    const card = a.store.threads.read(main).at(-1);
    expect(card?.text).toBe('**Set up?**');
    expect(card?.actions?.map((x) => x.label)).toEqual(['Set up', 'Skip']);
    expect(fake.calls().some((c) => c.tool === 'setup-answer')).toBe(false);

    await a.setupStep(bare, 'start', 'yes');
    expect(fake.calls()).toContainEqual({
      tool: 'setup-answer',
      project: bare,
      args: {
        answers: { start: 'yes' },
        go: false,
        platform: 'claude',
        id: 'start',
        choice: 'yes',
      },
    });
    const said = a.store.threads.read(main).map((e) => e.text);
    expect(said).toContain('Set up');
    expect(said).toContain('Fake installed.');
    expect(said.at(-1)).toBe('Setup is complete. Tell me the next feature or epic.');
  });

  // His rule (2026-10-26): no 🔔 line and no popup. The ticket's chat says why it stopped, in
  // its own words, with the exact steps only you can do.
  it('a stop shows no 🔔 line and no popup: the chat explains it, with your terminal steps', async () => {
    const claude = fakeClaude('turn');
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    const steps = [{ label: 'Skip AC-5', command: 'faketool skip 2026-10-13-add-csv-export AC-5' }];
    fake.answer('tickets', [makeTicket({ waitsForYou: 'checks failed', personSteps: steps })]);
    await a.refresh(project);
    expect(
      threadTexts(a, '2026-10-13-add-csv-export').filter((t) => t.startsWith('Needs you')),
    ).toEqual([]);
    expect(notified).toEqual([]);
    await vi.waitFor(
      () => {
        const asked = claude
          .calls()
          .map((c) => c.stdin)
          .join('\n');
        expect(asked).toMatch(/stopped this ticket/);
        expect(asked).toContain('faketool skip 2026-10-13-add-csv-export AC-5');
      },
      { timeout: 10_000 },
    );
  });

  it('notices a finished run by its exit code, shows its summary, and lets the tool go on', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    const log = path.join(project, 'coder.log');
    writeFileSync(log, '{"type":"result","result":"All tasks done."}\n');
    fake.answer('runs', {
      '2026-10-13-add-csv-export': [run('build', log, 0, 'All tasks done.')],
    });
    fake.answer('next', [{ kind: 'started', what: 'review' }]);
    await a.refresh(project);
    const entries = a.store.threads.read({ project, thread: '2026-10-13-add-csv-export' });
    expect(entries).toContainEqual(
      expect.objectContaining({ text: 'Build done: 0 commits.', shown: true }),
    );
    expect(entries).toContainEqual(
      expect.objectContaining({ kind: 'report', text: 'All tasks done.', shown: false }),
    );
    await vi.waitFor(() =>
      expect(a.store.threads.read({ project, thread: '2026-10-13-add-csv-export' })).toContainEqual(
        expect.objectContaining({ text: 'Review started.', shown: false }),
      ),
    );
  });

  // A run ends and the tool's view already says "needs you" for what its next step will do by
  // itself (a blocking review: the next step starts the fixing coder). 2026-10-23 this showed a
  // stop card and started a chat turn 5 seconds before the coder started.
  it('holds a stop seen as a run ends until the next step has run, and drops it if the step moved on', async () => {
    const claude = fakeClaude('turn');
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    const T = '2026-10-13-add-csv-export';
    const log = path.join(project, 'reviewer.log');
    writeFileSync(log, '{"type":"result","result":"blocking"}\n');
    fake.answer('runs', { [T]: [run('review', log, 0, null)] });
    fake.answer('tickets', [makeTicket({ waitsForYou: 'verdict: blocking — a.ts:1 no test' })]);
    fake.slow('next', 1500);
    fake.answer('next', [{ kind: 'started', what: 'fix' }]);
    await a.refresh(project);
    // While the next step runs, the tool starts the coder: the ticket no longer waits.
    fake.answer('runs', {});
    fake.answer('tickets', [makeTicket({ ...building })]);
    await vi.waitFor(
      () =>
        expect(a.store.threads.read({ project, thread: T })).toContainEqual(
          expect.objectContaining({ text: 'Review found issues: the coder is fixing them.' }),
        ),
      { timeout: 10_000 },
    );
    await a.refresh(project);
    expect(threadTexts(a, T).filter((t) => t.startsWith('Needs you'))).toEqual([]);
    expect(notified).toEqual([]);
    expect(claude.calls().filter((c) => c.stdin.includes('stopped this ticket'))).toEqual([]);
  });

  it('still explains a stop the next step could not move, with no 🔔 and no popup', async () => {
    const claude = fakeClaude('turn');
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    const T = '2026-10-13-add-csv-export';
    const log = path.join(project, 'reviewer.log');
    writeFileSync(log, '{"type":"result","result":"blocking"}\n');
    fake.answer('runs', { [T]: [run('review', log, 0, null)] });
    fake.answer('tickets', [makeTicket({ waitsForYou: 'max review rounds (3) reached' })]);
    fake.answer('next', [{ kind: 'waits', reason: 'max review rounds (3) reached — needs you' }]);
    await a.refresh(project);
    fake.answer('runs', {});
    await vi.waitFor(
      () =>
        expect(
          claude
            .calls()
            .map((c) => c.stdin)
            .join('\n'),
        ).toMatch(/stopped this ticket[\s\S]*max review rounds/),
      { timeout: 10_000 },
    );
    expect(threadTexts(a, T).filter((t) => t.startsWith('Needs you'))).toEqual([]);
    expect(notified).toEqual([]);
  });

  it('shows the same run line once when two runs end alike', async () => {
    settings.autoAdvance = false;
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    const log = path.join(project, 'review.log');
    writeFileSync(log, '{"type":"result","result":"clean"}\n');
    const clean = makeTicket({ review: { state: 'clean', findings: [] } });
    fake.answer('tickets', [clean]);
    const second = { ...run('review', log, 0, null), key: 'review-1700000000001' };
    fake.answer('runs', { [clean.id]: [run('review', log, 0, null), second] });
    await a.refresh(project);
    const shown = a.store.threads
      .read({ project, thread: clean.id })
      .filter((e) => e.shown && e.text === 'Review done: clean.');
    expect(shown).toHaveLength(1);
  });

  it('keeps a failed run as a finding', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    const log = path.join(project, 'coder.log');
    writeFileSync(log, 'crashed early\n');
    fake.answer('runs', { '2026-10-13-add-csv-export': [run('build', log, 1, null)] });
    await a.refresh(project);
    const entries = a.store.threads.read({ project, thread: '2026-10-13-add-csv-export' });
    expect(entries).toContainEqual(
      expect.objectContaining({
        kind: 'finding',
        text: 'Build stopped with an error (exit 1). Details on the right.',
      }),
    );
  });

  it('still shows a finished run when another run cannot be read', async () => {
    settings.autoAdvance = false;
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    // The coder's log is gone: copying it throws, like a log the tool just deleted at close.
    const gone = path.join(project, 'gone.log');
    const log = path.join(project, 'reviewer.log');
    writeFileSync(log, '{"type":"result","result":"No findings."}\n');
    fake.answer('runs', {
      '2026-10-13-add-csv-export': [
        run('build', gone, 0, null),
        run('review', log, 0, 'No findings.'),
      ],
    });
    await a.refresh(project);
    const entries = a.store.threads.read({ project, thread: '2026-10-13-add-csv-export' });
    expect(entries).toContainEqual(
      expect.objectContaining({ text: 'Review finished.', shown: true }),
    );
    expect(entries).toContainEqual(
      expect.objectContaining({ kind: 'report', text: 'No findings.', shown: false }),
    );
    expect(entries.filter((e) => e.kind === 'error')).toEqual([]);
  });

  it('does not ring for old tickets on the first look, and shows no 🔔 for them', async () => {
    fake.answer('tickets', [makeTicket({ waitsForYou: 'checks failed' })]);
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    expect(notified).toEqual([]);
    expect(threadTexts(a, '2026-10-13-add-csv-export')).not.toContain('Needs you: checks failed');
    expect(a.store.threads.read({ project, thread: '2026-10-13-add-csv-export' })).toContainEqual(
      expect.objectContaining({ kind: 'needs-you', shown: false }),
    );
  });

  it('only shows state in a second window, and writes nothing', async () => {
    leader = false;
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    const snap = lastSnapshot();
    expect(snap?.type === 'snapshot' && snap.snapshot.projects[0]?.tickets).toHaveLength(1);
    expect(a.store.threads.read({ project, thread: '2026-10-13-add-csv-export' })).toEqual([]);
  });

  it("writes the shown thread into the repo's .elaia/ (ignored by git) when the ticket closes", async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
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
    await a.useTool(project, 'faketool');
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
    await a.useTool(project, 'faketool');
    await a.send({ project, thread: '2026-10-13-add-csv-export' }, 'how far?');
    const [call] = claude.calls();
    expect(call?.cwd).toBe(worktree);
    expect(call?.stdin).toContain('continuing ticket 2026-10-13-add-csv-export');
    // A coder is building: edits are blocked by the read-only hook, and the tool list stays the same.
    expect(call?.env.ELAIA_READ_ONLY).toBe('1');
    const denied = call?.args[call.args.indexOf('--disallowedTools') + 1]?.split(',') ?? [];
    expect(denied).not.toEqual(expect.arrayContaining(['Edit']));
    expect(denied).not.toEqual(expect.arrayContaining(['Write']));
    expect(call?.args[call.args.indexOf('--append-system-prompt') + 1]).toMatch(/coder is working/);
  });

  it('starts a fresh session with the thread when the saved one is gone', async () => {
    const claude = fakeClaude('turn');
    claude.resumeFails();
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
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
    expect(calls[1]?.stdin).toContain('[Agent] Earlier answer.');
    expect(calls[1]?.stdin.match(/hello again/g)).toHaveLength(1);
    expect(threadTexts(a, 'project').filter((t) => t === 'hello again')).toHaveLength(1);
    expect(threadTexts(a, 'project')).toContain('It says hello from file "a".');
  });

  it('keeps edits blocked while the coder works', async () => {
    const claude = fakeClaude('turn');
    fake.answer('tickets', [makeTicket(building)]);
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    const ref = { project, thread: '2026-10-13-add-csv-export' };
    a.store.sessions.allow(ref, 'Bash(rm:*)');
    await a.allow(ref, 'Write');
    expect(threadTexts(a, ref.thread).at(-1)).toContain('Edits stay blocked');
    await a.send(ref, 'status?');
    expect(claude.calls()[0]?.args.join(' ')).not.toContain('Bash(rm:*)');

    settings = { ...settings, agent: 'command', agentCommand: 'cat' };
    await a.send(ref, 'and now?');
    expect(threadTexts(a, ref.thread).at(-1)).toContain('waits until the coder finishes');
  });

  it("sees the edit rule in Bash(echo it's),Edit while the coder works", async () => {
    fakeClaude('turn');
    fake.answer('tickets', [makeTicket(building)]);
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    const ref = { project, thread: '2026-10-13-add-csv-export' };
    await a.allow(ref, "Bash(echo it's),Edit");
    expect(threadTexts(a, ref.thread).at(-1)).toContain('Edits stay blocked');
  });

  // `Bash(echo x),Edit,y))` comes from the command `echo x),Edit,y)`: Claude reads a bare Edit.
  it.each(['Bash(echo x),Edit,y))', 'Bash(echo x),Edit(*),y))', 'Bash(ls $(pwd) Bash .)'])(
    'never keeps %s, which Claude reads as more rules',
    async (rule) => {
      fakeClaude('turn');
      const a = app();
      await a.addProject(project);
      await a.useTool(project, 'faketool');
      const ref = { project, thread: '2026-10-13-add-csv-export' };
      await a.allow(ref, rule);
      expect(threadTexts(a, ref.thread).at(-1)).toContain("can't allow");
      expect(a.store.sessions.allowed(ref)).toEqual([]);
    },
  );

  it('saves rules with no edit in them while the coder works', async () => {
    fakeClaude('turn');
    fake.answer('tickets', [makeTicket(building)]);
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    const ref = { project, thread: '2026-10-13-add-csv-export' };
    await a.allow(ref, 'Bash(npm test:*),Bash(echo "Edit, done"),Read');
    expect(threadTexts(a, ref.thread).at(-1)).toContain('Saved.');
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
    await a.useTool(project, 'faketool');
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
    await a.useTool(project, 'faketool');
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
    await a.useTool(project, 'faketool');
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
    await a.useTool(project, 'faketool');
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
    await a.useTool(project, 'faketool');
    fake.answer('tickets', [newIdea()]);
    await a.send({ project, thread: 'project' }, 'hi');
    expect(threadTexts(a, 'project')).not.toContain(handedOff);
  });

  it("briefs the new ticket with the turn's own line, not one typed while it ran", async () => {
    const claude = fakeClaude('turn');
    const release = claude.hold();
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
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
      expect(claude.calls().some((c) => c.stdin.includes('Plan it.'))).toBe(true),
    );
  });
});
