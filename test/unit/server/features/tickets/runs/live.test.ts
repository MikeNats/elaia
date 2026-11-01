import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App, type Settings } from '@/server/app';
import { createStore } from '@/server/store/saved';
import { chatKey, type ToWebview } from '@/shared';
import { fakePlugin, withPlugin } from '../../../../../support/fakePlugin';
import { makeTicket } from '../../../../../support/ticket';

const ID = '2026-10-13-add-csv-export';

describe('live coder lines', { timeout: 20_000 }, () => {
  let project: string;
  let fake: ReturnType<typeof fakePlugin>;
  let posted: ToWebview[];
  let made: App[] = [];
  const settings: Settings = {
    plugins: [],
    platform: 'claude',
    agent: 'claude',
    claudePath: 'claude',
    agentCommand: '',
    permissionMode: 'acceptEdits',
    allowedTools: [],
  };
  const working = makeTicket({ stage: 'building', working: true, builder: 'running' });
  const looks = () => fake.calls().filter((c) => c.tool === 'live-lines');
  const shown = () => {
    const last = posted.filter((m) => m.type === 'snapshot').at(-1);
    return last?.type === 'snapshot'
      ? last.snapshot.coderLines?.[chatKey({ project, thread: ID })]
      : undefined;
  };

  async function start(leader = true) {
    const a = createApp({
      store: withPlugin(
        createStore(mkdtempSync(path.join(tmpdir(), 'elaia-live-store-'))),
        fake.plugin,
      ),
      settings: () => settings,
      post: (m) => posted.push(m),
      notify: () => undefined,
      isLeader: () => leader,
      now: () => new Date().toISOString(),
    });
    made.push(a);
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    return a;
  }

  beforeEach(() => {
    project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-live-project-')));
    posted = [];
    fake = fakePlugin();
    fake.answer('detect', { installed: true });
    fake.answer('tickets', [working]);
  });
  afterEach(async () => {
    await Promise.all(made.map((a) => a.dispose()));
    made = [];
  });

  it('asks from where it stopped, and shows the new lines', async () => {
    const a = await start();
    fake.answer('live-lines', { lines: ['one'], next: 10 });
    await a.lookAtCoders();
    expect(looks().at(-1)?.args).toEqual({ id: ID, since: 0 });
    fake.answer('live-lines', { lines: ['two'], next: 20 });
    await a.lookAtCoders();
    expect(looks().at(-1)?.args).toEqual({ id: ID, since: 10 });
    expect(shown()).toEqual(['one', 'two']);
  });

  it('keeps only the newest lines', async () => {
    const a = await start();
    const many = Array.from({ length: 40 }, (_, i) => `line ${i}`);
    fake.answer('live-lines', { lines: many, next: 10 });
    await a.lookAtCoders();
    expect(shown()).toEqual(many.slice(-30));
  });

  it('takes one last look after the coder ended, then stops looking', async () => {
    const a = await start();
    fake.answer('live-lines', { lines: ['working'], next: 10 });
    await a.lookAtCoders();
    fake.answer('tickets', [makeTicket({ stage: 'building', builder: 'done' })]);
    await a.refresh(project);
    fake.answer('live-lines', { lines: ['last words'], next: 20 });
    await a.lookAtCoders();
    expect(shown()).toEqual(['working', 'last words']);
    const before = looks().length;
    await a.lookAtCoders();
    expect(looks()).toHaveLength(before);
  });

  it('never looks at a ticket with no coder running', async () => {
    fake.answer('tickets', [makeTicket()]);
    const a = await start();
    await a.lookAtCoders();
    expect(looks()).toEqual([]);
  });

  it('a look that fails shows nothing new and tries from the same place', async () => {
    const a = await start();
    fake.answer('live-lines', { lines: ['one'], next: 10 });
    await a.lookAtCoders();
    fake.fail('live-lines', 'no log');
    await a.lookAtCoders();
    expect(shown()).toEqual(['one']);
    expect(looks().at(-1)?.args).toEqual({ id: ID, since: 10 });
  });
});
