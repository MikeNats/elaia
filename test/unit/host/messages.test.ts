import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/app';
import { handleMessage, type MessageContext } from '@/host/messages';
import type { ToWebview } from '@/shared';
import { createStore } from '@/store';
import { FAKE_CLAUDE } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

// VS Code itself, faked: the host only needs to open a folder here.
const { executeCommand, terminal, createTerminal, showTextDocument } = vi.hoisted(() => {
  const terminal = { show: vi.fn(), sendText: vi.fn() };
  const showTextDocument = vi.fn();
  return {
    executeCommand: vi.fn(),
    terminal,
    createTerminal: vi.fn(() => terminal),
    showTextDocument,
  };
});
vi.mock('vscode', () => ({
  commands: { executeCommand },
  window: { createTerminal, showTextDocument },
  Uri: { file: (fsPath: string) => ({ fsPath }) },
}));

const settings: Settings = {
  plugins: [],
  platform: 'claude',
  agent: 'claude',
  claudePath: FAKE_CLAUDE,
  agentCommand: '',
  permissionMode: 'acceptEdits',
  allowedTools: [],
  autoAdvance: false,
};

const newDir = (prefix: string) => realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
const file = { name: 'notes.md', data: Buffer.from('# notes\n').toString('base64') };

// `project` is added to Elaia; `stranger` is a real folder Elaia does not know.
let project: string;
let stranger: string;
let app: App;
let posted: ToWebview[];
let ctx: MessageContext;
const errors = () => posted.flatMap((m) => (m.type === 'error' ? [m.text] : []));

beforeEach(() => {
  project = newDir('elaia-msg-project-');
  stranger = newDir('elaia-msg-stranger-');
  const store = createStore(newDir('elaia-msg-store-'));
  store.projects.add(project);
  app = createApp({
    store: withPlugin(store, fakePlugin().plugin),
    settings: () => settings,
    post: () => {},
    notify: () => {},
    isLeader: () => true,
    now: () => '2026-10-17T10:00:00Z',
  });
  posted = [];
  ctx = {
    app,
    post: (m) => {
      posted.push(m);
    },
    projectsChanged: vi.fn(),
    ready: vi.fn(),
    showChat: vi.fn(),
    focusThread: vi.fn(),
    opened: vi.fn(),
    ownWindow: vi.fn(async () => {}),
  };
  executeCommand.mockClear();
  createTerminal.mockClear();
  showTextDocument.mockClear();
  terminal.sendText.mockClear();
});

describe('handleMessage: the project', () => {
  it('refuses drop-files for a project Elaia does not know, and writes no file', async () => {
    const save = vi.spyOn(app, 'saveInbox');
    await handleMessage({ type: 'drop-files', project: stranger, files: [file] }, ctx);
    expect(errors()).toEqual([`Elaia does not know the project ${stranger}.`]);
    expect(save).not.toHaveBeenCalled();
    expect(readdirSync(stranger)).toEqual([]);
  });

  it('refuses approve-epic for a project Elaia does not know', async () => {
    const approve = vi.spyOn(app, 'approveEpic');
    const msg = {
      type: 'approve-epic',
      project: stranger,
      epic: 'publish-polish',
      approval: 'epic',
    };
    await handleMessage(msg, ctx);
    expect(errors()).toEqual([`Elaia does not know the project ${stranger}.`]);
    expect(approve).not.toHaveBeenCalled();
    expect(readdirSync(stranger)).toEqual([]);
    expect(app.store.threads.list(stranger)).toEqual([]);
  });

  it('lets a known project through', async () => {
    await handleMessage({ type: 'drop-files', project, files: [file] }, ctx);
    expect(errors()).toEqual([]);
    expect(existsSync(path.join(project, 'docs', 'elaia', 'inbox', 'notes.md'))).toBe(true);
  });
});

describe('handleMessage: model and effort', () => {
  it('saves the effort picked for a chat and says so in the snapshot', async () => {
    const seen: ToWebview[] = [];
    const store = createStore(newDir('elaia-msg-effort-'));
    store.projects.add(project);
    const own = createApp({
      store,
      settings: () => settings,
      post: (m) => seen.push(m),
      notify: () => {},
      isLeader: () => true,
      now: () => '2026-10-22T10:00:00Z',
    });
    const thread = 'project';
    await handleMessage(
      { type: 'set-effort', project, thread, effort: 'max' },
      { ...ctx, app: own },
    );
    expect(errors()).toEqual([]);
    expect(own.store.efforts.get({ project, thread })).toBe('max');
    const snap = seen.filter((m) => m.type === 'snapshot').at(-1);
    const key = snap?.type === 'snapshot' ? snap.snapshot.chosenEfforts : undefined;
    expect(Object.values(key ?? {})).toEqual(['max']);
    expect(snap?.type === 'snapshot' && snap.snapshot.efforts?.map((e) => e.id)).toContain('xhigh');
  });

  it('refuses an empty effort', async () => {
    await handleMessage({ type: 'set-effort', project, thread: 'project', effort: '' }, ctx);
    expect(errors()[0]).toContain('does not understand');
  });
});

describe('handleMessage: the commit choice', () => {
  it('saves No commit for this chat only, and says so in the snapshot', async () => {
    const seen: ToWebview[] = [];
    const store = createStore(newDir('elaia-msg-commit-'));
    store.projects.add(project);
    const own = createApp({
      store,
      settings: () => settings,
      post: (m) => seen.push(m),
      notify: () => {},
      isLeader: () => true,
      now: () => '2026-10-22T10:00:00Z',
    });
    const thread = 'project';
    await handleMessage(
      { type: 'set-commit', project, thread, commit: 'no-commit' },
      { ...ctx, app: own },
    );
    expect(errors()).toEqual([]);
    expect(own.store.commits.get({ project, thread })).toBe('no-commit');
    expect(own.store.commits.get({ project, thread: 'epic-x' })).toBeNull();
    const snap = seen.filter((m) => m.type === 'snapshot').at(-1);
    expect(snap?.type === 'snapshot' && snap.snapshot.chosenCommits).toEqual({
      [`${project}::project`]: 'no-commit',
    });
  });

  it('refuses a choice it does not know', async () => {
    await handleMessage({ type: 'set-commit', project, thread: 'project', commit: 'maybe' }, ctx);
    expect(errors()[0]).toContain('does not understand');
  });

  it('Commit all now runs the commit turn in that chat', async () => {
    const commitNow = vi.spyOn(app, 'commitNow').mockResolvedValue();
    await handleMessage({ type: 'commit-now', project, thread: 'project' }, ctx);
    expect(errors()).toEqual([]);
    expect(commitNow).toHaveBeenCalledWith({ project, thread: 'project' });
  });
});

describe('handleMessage: names', () => {
  it('refuses epic ../../y and writes no file', async () => {
    const approve = vi.spyOn(app, 'approveEpic');
    await handleMessage({ type: 'approve-epic', project, epic: '../../y', approval: 'epic' }, ctx);
    expect(errors()).toHaveLength(1);
    expect(errors()[0]).toContain('Elaia got a message it does not understand');
    expect(approve).not.toHaveBeenCalled();
    expect(readdirSync(project)).toEqual([]);
  });

  it('refuses ticket --force and runs nothing', async () => {
    const advance = vi.spyOn(app, 'advance');
    await handleMessage({ type: 'advance', project, ticket: '--force' }, ctx);
    expect(errors()).toHaveLength(1);
    expect(errors()[0]).toContain('does not understand');
    expect(advance).not.toHaveBeenCalled();
  });

  it('refuses thread epic-../../y and starts no agent', async () => {
    const send = vi.spyOn(app, 'send');
    await handleMessage({ type: 'send', project, thread: 'epic-../../y', text: 'hi' }, ctx);
    expect(errors()).toHaveLength(1);
    expect(errors()[0]).toContain('does not understand');
    expect(send).not.toHaveBeenCalled();
  });
});

describe('handleMessage: open-folder', () => {
  const id = '2026-10-13-add-csv-export';

  it('opens the worktree of the ticket it names', async () => {
    vi.spyOn(app, 'ticket').mockReturnValue(makeTicket({ worktree: '/wt/csv' }));
    await handleMessage({ type: 'open-folder', project, ticket: id }, ctx);
    expect(errors()).toEqual([]);
    expect(executeCommand).toHaveBeenCalledWith(
      'vscode.openFolder',
      { fsPath: '/wt/csv' },
      { forceNewWindow: true },
    );
  });

  it('says so when the ticket has no worktree', async () => {
    vi.spyOn(app, 'ticket').mockReturnValue(makeTicket({ worktree: null }));
    await handleMessage({ type: 'open-folder', project, ticket: id }, ctx);
    expect(errors()).toEqual([`Ticket ${id} has no worktree yet.`]);
    expect(executeCommand).not.toHaveBeenCalled();
  });

  it('takes no path, and an open-file with no project is refused', async () => {
    await handleMessage({ type: 'open-folder', path: '/etc' }, ctx);
    await handleMessage({ type: 'open-file', path: '/etc/passwd' }, ctx);
    expect(errors()).toHaveLength(2);
    expect(errors().every((t) => t.includes('does not understand'))).toBe(true);
    expect(executeCommand).not.toHaveBeenCalled();
  });
});

describe('handleMessage: open-file', () => {
  it('opens a file of the project in the editor, and nothing outside it', async () => {
    mkdirSync(path.join(project, 'docs'));
    writeFileSync(path.join(project, 'docs', 'plan.md'), '# Plan');
    await handleMessage({ type: 'open-file', project, path: 'docs/plan.md' }, ctx);
    expect(errors()).toEqual([]);
    expect(showTextDocument).toHaveBeenCalledWith(
      { fsPath: path.join(project, 'docs', 'plan.md') },
      { preview: true },
    );
    showTextDocument.mockClear();
    await handleMessage({ type: 'open-file', project, path: '../x' }, ctx);
    expect(showTextDocument).not.toHaveBeenCalled();
  });
});

describe('handleMessage: a step only a person may do', () => {
  const ticket = '2026-10-13-add-csv-export';
  const step = { label: 'Skip AC-4', command: 'tool skip AC-4 --reason "x"' };

  it("types the ticket's own command into a terminal in the project, and does not run it", async () => {
    vi.spyOn(app, 'ticket').mockReturnValue(makeTicket({ id: ticket, personSteps: [step] }));
    await handleMessage({ type: 'terminal', project, ticket, command: step.command }, ctx);
    expect(createTerminal).toHaveBeenCalledWith(expect.objectContaining({ cwd: project }));
    expect(terminal.sendText).toHaveBeenCalledWith(step.command, false);
    expect(errors()).toEqual([]);
  });

  it('says so when the step is gone, and opens nothing', async () => {
    vi.spyOn(app, 'ticket').mockReturnValue(makeTicket({ id: ticket, personSteps: [] }));
    await handleMessage({ type: 'terminal', project, ticket, command: step.command }, ctx);
    expect(createTerminal).not.toHaveBeenCalled();
    expect(errors()).toEqual(['That step is gone. The ticket moved on.']);
  });

  it('types nothing that is not one of the ticket steps now, whatever its place', async () => {
    const other = { label: 'Close it', command: 'tool close --force' };
    vi.spyOn(app, 'ticket').mockReturnValue(makeTicket({ id: ticket, personSteps: [other] }));
    await handleMessage({ type: 'terminal', project, ticket, command: step.command }, ctx);
    expect(createTerminal).not.toHaveBeenCalled();
    expect(errors()).toEqual(['That step is gone. The ticket moved on.']);
  });

  it('refuses a step sent by its place, and the tool buttons of an unknown project', async () => {
    await handleMessage({ type: 'terminal', project, ticket, step: 0 }, ctx);
    await handleMessage({ type: 'use-tool', project: stranger, tool: 'faketool' }, ctx);
    await handleMessage({ type: 'run-plugin', project: stranger, id: 'c1' }, ctx);
    expect(createTerminal).not.toHaveBeenCalled();
    expect(errors()[0]).toMatch(/does not understand/);
    expect(errors()[1]).toBe(`Elaia does not know the project ${stranger}.`);
    expect(errors()[2]).toBe(`Elaia does not know the project ${stranger}.`);
  });
});
