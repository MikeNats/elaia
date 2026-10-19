import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App, type Settings } from '@/app';
import { cardLine, PROJECT_THREAD, type ThreadRef } from '@/shared';
import { createStore } from '@/store';
import { FAKE_CLAUDE, fakeClaude } from '../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../support/fakePlugin';
import { makeTicket } from '../../support/ticket';

let project: string;
let settings: Settings;
let fake: ReturnType<typeof fakePlugin>;
const T = makeTicket().id;

const app = () =>
  createApp({
    store: withPlugin(
      createStore(mkdtempSync(path.join(tmpdir(), 'elaia-tw-store-'))),
      fake.plugin,
    ),
    settings: () => settings,
    post: () => undefined,
    notify: () => undefined,
    isLeader: () => true,
    now: () => '2026-10-19T10:00:00Z',
  });
const main = () => ({ project, thread: PROJECT_THREAD });
const chat = () => ({ project, thread: T });
// The open card of a chat: its button kinds.
const openCard = (a: App, ref: ThreadRef) => {
  const kept = a.store.threads.read(ref);
  const { open } = cardLine(kept);
  return open < 0 ? [] : (kept[open]!.actions ?? []).map((x) => x.kind);
};
const trustHash = (a: App, ref: ThreadRef) =>
  a.store.threads
    .read(ref)
    .flatMap((e) => e.actions ?? [])
    .findLast((x) => x.kind === 'trust')?.value ?? '';
// Something the repo can run: Trust is needed.
const untrusted = () =>
  writeFileSync(path.join(project, '.mcp.json'), '{"mcpServers":{"db":{"command":"npx db"}}}');

beforeEach(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-tw-project-')));
  fake = fakePlugin();
  fake.answer('detect', { installed: true });
  fake.answer('tickets', [makeTicket({ stage: 'building', summary: 'coded' })]);
  fakeClaude('turn');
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

describe('Trust where you are', { timeout: 20_000 }, () => {
  it('a message in a ticket chat: the Trust card comes there, and one Trust closes them all', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    untrusted();
    await a.send(chat(), 'hello');
    expect(openCard(a, chat())).toEqual(['trust', 'not-trust']);
    await a.trust(project, trustHash(a, chat()), T);
    expect(openCard(a, chat())).toEqual([]);
    expect(openCard(a, main())).toEqual([]);
  });

  it('a run that ends while not trusted: its next step waits, then runs after Trust', async () => {
    const a = app();
    await a.addProject(project);
    await a.useTool(project, 'faketool');
    untrusted();
    const log = path.join(project, 'qa.log');
    writeFileSync(log, '{"type":"result","result":"QA done."}\n');
    const ended = {
      role: 'qa',
      key: 'qa-1',
      startedAt: '1700000000000',
      log,
      exitCode: 0,
      lastWords: 'QA done.',
    };
    fake.answer('runs', { [T]: [ended] });
    fake.answer('next', [{ kind: 'started', what: 'review' }]);
    await a.refresh(project);
    expect(fake.calls().some((c) => c.tool === 'next')).toBe(false);
    expect(openCard(a, chat())).toEqual(['trust', 'not-trust']);
    fake.answer('runs', {});
    await a.trust(project, trustHash(a, chat()), T);
    await vi.waitFor(() => expect(fake.calls().some((c) => c.tool === 'next')).toBe(true), {
      timeout: 5_000,
    });
  });
});
