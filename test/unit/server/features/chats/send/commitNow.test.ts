import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App, type Settings } from '@/server/app';
import { MAIN_CHAT, chatKey, type ScreenState, type ToWebview } from '@/shared';
import { createStore } from '@/server/store/saved';
import { FAKE_CLAUDE, fakeClaude } from '../../../../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../../../../support/fakePlugin';
import { makeTicket } from '../../../../../support/ticket';

const NO_COMMIT = [
  'Bash(git commit:*)',
  'Bash(git commit)',
  'Bash(git -C * commit*)',
  'Bash(*&& git commit*)',
  'Bash(*; git commit*)',
];
const PROMPT =
  'Commit all the work in this folder now: one commit with a short, plain message. Do not add a co-author line.';

let project: string;
let posted: ToWebview[];
let claude: ReturnType<typeof fakeClaude>;

const main = () => ({ project, thread: MAIN_CHAT });
// The deny rules a claude call was started with.
const deniedIn = (n: number): string[] => {
  const args = claude.calls()[n]?.args ?? [];
  return (args[args.indexOf('--disallowedTools') + 1] ?? '').split(',');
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
    platform: 'claude',
    agent: 'claude',
    claudePath: FAKE_CLAUDE,
    agentCommand: '',
    permissionMode: 'acceptEdits',
    allowedTools: [],
  };
  const a = createApp({
    store: withPlugin(createStore(mkdtempSync(path.join(tmpdir(), 'elaia-commit-'))), fake.plugin),
    settings: () => settings,
    post: (m) => posted.push(m),
    notify: () => undefined,
    isLeader: () => true,
    now: () => '2026-10-22T10:00:00Z',
  });
  await a.addProject(project);
  await a.useTool(project, 'faketool');
  return a;
}

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-commit-project-')));
  posted = [];
  claude = fakeClaude('turn');
});

describe('the commit choice of a chat', { timeout: 30_000 }, () => {
  it('No commit: the agent gets the git commit rules; the snapshot says the choice', async () => {
    const a = await ready();
    a.store.commits.set(main(), 'no-commit');
    a.snapshot();
    expect(lastSnapshot()?.chosenCommits).toEqual({ [chatKey(main())]: 'no-commit' });
    await a.send(main(), 'hello');
    expect(deniedIn(0)).toEqual(expect.arrayContaining(NO_COMMIT));
  });

  it('Commit all now: one turn with its prompt and none of those rules', async () => {
    const a = await ready();
    a.store.commits.set(main(), 'no-commit');
    await a.commitNow(main());
    const call = claude.calls()[0];
    expect(call?.stdin).toContain(PROMPT);
    for (const rule of NO_COMMIT) expect(deniedIn(0)).not.toContain(rule);
    const yours = a.store.threads.read(main()).filter((e) => e.kind === 'you');
    expect(yours.at(-1)?.text).toBe('Commit all now');
    // The next turn is a plain one again.
    await a.send(main(), 'more');
    expect(deniedIn(1)).toEqual(expect.arrayContaining(NO_COMMIT));
  });

  it('Commit: no git commit rules', async () => {
    const a = await ready();
    await a.send(main(), 'hello');
    for (const rule of NO_COMMIT) expect(deniedIn(0)).not.toContain(rule);
  });
});
