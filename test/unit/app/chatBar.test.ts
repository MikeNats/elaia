import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App, type Settings } from '@/app';
import { PROJECT_THREAD, threadKey, type Snapshot, type ToWebview } from '@/shared';
import { createStore } from '@/store';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

let project: string;
let settings: Settings;
let posted: ToWebview[];
let fake: ReturnType<typeof fakePlugin>;
let claude: ReturnType<typeof fakeClaude>;

const main = () => ({ project, thread: PROJECT_THREAD });
const lastSnapshot = (): Snapshot | undefined => {
  const snap = posted.filter((m) => m.type === 'snapshot').at(-1);
  return snap?.type === 'snapshot' ? snap.snapshot : undefined;
};

async function ready(): Promise<App> {
  const mine = posted;
  const a = createApp({
    store: withPlugin(
      createStore(mkdtempSync(path.join(tmpdir(), 'elaia-bar-store-'))),
      fake.plugin,
    ),
    settings: () => settings,
    post: (m) => mine.push(m),
    notify: () => undefined,
    isLeader: () => true,
    now: () => '2026-10-22T10:00:00Z',
  });
  await a.addProject(project);
  await a.useTool(project, 'faketool');
  return a;
}

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-bar-project-')));
  posted = [];
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('tickets', [makeTicket()]);
  claude = fakeClaude('turn');
  settings = {
    plugins: [],
    platform: 'claude',
    agent: 'claude',
    claudePath: FAKE_CLAUDE,
    agentCommand: '',
    permissionMode: 'acceptEdits',
    allowedTools: [],
    autoAdvance: false,
  };
});

describe('chat bar: what the agent says about itself', { timeout: 30_000 }, () => {
  it("keeps Claude's commands per project and its real model per chat", async () => {
    const a = await ready();
    expect(lastSnapshot()?.slashCommands).toEqual({});
    await a.send(main(), 'hello');
    expect(lastSnapshot()?.slashCommands).toEqual({ [project]: ['review', 'compact'] });
    expect(lastSnapshot()?.modelNames).toEqual({ [threadKey(main())]: 'Opus 4.6' });
  });

  it('sends the model and effort picked for the chat', async () => {
    const a = await ready();
    a.store.models.set(main(), 'sonnet');
    a.store.efforts.set(main(), 'xhigh');
    await a.send(main(), 'hello');
    const args = claude.calls()[0]?.args.join(' ') ?? '';
    expect(args).toContain('--model sonnet');
    expect(args).toContain('--effort xhigh');
    expect(lastSnapshot()?.chosenEfforts).toEqual({ [threadKey(main())]: 'xhigh' });
  });

  it('a command agent has no efforts', async () => {
    settings = { ...settings, agent: 'command', agentCommand: 'cat > /dev/null; echo hi' };
    await ready();
    expect(lastSnapshot()?.efforts).toEqual([]);
  });
});
