import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/app';
import { PROJECT_THREAD } from '@/shared';
import { createStore } from '@/store';
import { FAKE_GLAFKA, fakeGlafkaDir } from '../../support/fakeGlafka';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { makeGlafkaTicket } from '../../support/ticket';
import { glafkaPlugin, withPlugin } from '../../support/plugins';

let project: string;
let settings: Settings;
let claude: ReturnType<typeof fakeClaude>;

const app = () =>
  createApp({
    store: withPlugin(
      createStore(mkdtempSync(path.join(tmpdir(), 'elaia-busy-store-'))),
      glafkaPlugin(FAKE_GLAFKA),
    ),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    isLeader: () => true,
    now: () => '2026-10-17T10:00:00Z',
  });
const main = () => ({ project, thread: PROJECT_THREAD });
const lines = (a: App, kind: string) =>
  a.store.threads
    .read(main())
    .filter((e) => e.kind === kind)
    .map((e) => e.text);

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-busy-project-')));
  mkdirSync(path.join(project, '.glafka'));
  const fake = fakeGlafkaDir();
  fake.answer('poreia', { contract: 1, tickets: [makeGlafkaTicket()] });
  fake.answer('audit', { schema: 3, tickets: [], byRole: [] });
  claude = fakeClaude('turn');
  claude.slow(300);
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

describe('a message sent while a turn is still starting', { timeout: 20_000 }, () => {
  it('waits its turn and runs after the first one, in order, with no error', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'glafka');
    const one = a.send(main(), 'one');
    await new Promise((r) => setTimeout(r, 40));
    const two = a.send(main(), 'two');
    await Promise.all([one, two]);
    await vi.waitFor(() => expect(claude.calls()).toHaveLength(2));
    expect(lines(a, 'you').slice(-2)).toEqual(['one', 'two']);
    expect(lines(a, 'error')).toEqual([]);
    expect(claude.calls().map((c) => c.stdin.includes('two'))).toEqual([false, true]);
  });
});
