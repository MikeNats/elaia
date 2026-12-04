import { existsSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App } from '@/server/app';
import type { Settings } from '@/server/store/settings';
import { MAIN_CHAT, chatKey, type ScreenState, type ToClient } from '@/shared';
import { createStore } from '@/server/store/saved';
import { FAKE_CLAUDE, fakeClaude } from '../../../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../../../support/fakePlugin';
import { makeTicket } from '../../../../support/ticket';

const PROMPT =
  'Commit all the work in this folder now: one commit with a short, plain message. Do not add a co-author line.';

let project: string;
let posted: ToClient[];
let claude: ReturnType<typeof fakeClaude>;

const main = () => ({ project, thread: MAIN_CHAT });
// The chat's No commit flag, next to its live file: a hook on Bash checks it.
const noCommitFlag = (a: App) =>
  existsSync(a.store.live.file(main()).replace(/\.txt$/, '.no-commit'));
// What a claude call was started with, past the session id (the first call has none).
const started = (n: number) => {
  const args = claude.calls()[n]?.args ?? [];
  const kept = args.filter((a, i) => a !== '--resume' && args[i - 1] !== '--resume');
  return JSON.stringify([kept, claude.calls()[n]?.env]);
};
const lastSnapshot = (): ScreenState | undefined => {
  const snap = posted.filter((m) => m.type === 'snapshot').at(-1);
  return snap?.type === 'snapshot' ? snap.snapshot : undefined;
};

async function ready(): Promise<App> {
  const fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('tickets', [makeTicket()]);
  const settings: Settings = {
    plugins: [],
    claudePath: FAKE_CLAUDE,
    allowedTools: [],
  };
  const a = createApp({
    store: withPlugin(createStore(mkdtempSync(path.join(tmpdir(), 'elaia-commit-'))), fake.plugin),
    settings: () => settings,
    post: (m) => posted.push(m),
    notify: () => undefined,
    now: () => '2026-10-22T10:00:00Z',
  });
  await a.addProject(project);
  return a;
}

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-commit-project-')));
  posted = [];
  claude = fakeClaude('turn');
});

describe('the commit choice of a chat', { timeout: 30_000 }, () => {
  it('No commit: the flag is on; the snapshot says the choice', async () => {
    const a = await ready();
    a.store.commits.set(main(), 'no-commit');
    a.snapshot();
    expect(lastSnapshot()?.chosenCommits).toEqual({ [chatKey(main())]: 'no-commit' });
    await a.send(main(), 'hello');
    expect(noCommitFlag(a)).toBe(true);
  });

  it('Show the plan map: one turn that draws how the plan works as a Mermaid picture, changing nothing', async () => {
    const a = await ready();
    const ticket = { project, thread: makeTicket().id };
    await a.drawPlan(ticket);
    const text = claude.calls()[0]?.text ?? '';
    expect(text).toContain(path.join(project, `docs/faketool/${ticket.thread}/plan.md`));
    expect(text).toContain('Mermaid');
    expect(text).toContain('Change no file');
    // A picture of how it works for the person, never a map of the code.
    expect(text).toContain('from what I do to what I see');
    expect(text).toContain('a real example');
    expect(text).toContain('No file names');
    const yours = a.store.threads.read(ticket).filter((e) => e.kind === 'you');
    expect(yours.at(-1)?.text).toBe('Show the plan map');
  });

  it('HC4: Commit all now: one turn with its prompt and no flag, on the same claude', async () => {
    const a = await ready();
    a.store.commits.set(main(), 'no-commit');
    await a.send(main(), 'hello');
    await a.commitNow(main());
    const call = claude.calls()[1];
    expect(call?.text).toContain(PROMPT);
    expect(noCommitFlag(a)).toBe(false);
    const yours = a.store.threads.read(main()).filter((e) => e.kind === 'you');
    expect(yours.at(-1)?.text).toBe('Commit all now');
    // The next turn is a plain one again.
    await a.send(main(), 'more');
    expect(noCommitFlag(a)).toBe(true);
    expect(claude.spawns()).toHaveLength(1);
  });

  it('HC9: No commit on or off, and Commit all now, change nothing claude starts with', async () => {
    const a = await ready();
    await a.send(main(), 'one');
    a.store.commits.set(main(), 'no-commit');
    await a.send(main(), 'two');
    await a.commitNow(main());
    await a.send(main(), 'four');
    for (const n of [1, 2, 3]) expect(started(n)).toBe(started(0));
    expect(claude.spawns()).toHaveLength(1);
  });

  it('Commit: no flag', async () => {
    const a = await ready();
    await a.send(main(), 'hello');
    expect(noCommitFlag(a)).toBe(false);
  });
});
