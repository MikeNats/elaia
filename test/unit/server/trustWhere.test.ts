import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App, type Settings } from '@/server/app';
import { cardLine, MAIN_CHAT, type ChatRef } from '@/shared';
import { createStore } from '@/server/store/saved';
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
const main = () => ({ project, thread: MAIN_CHAT });
const chat = () => ({ project, thread: T });
// The open card of a chat: its button kinds.
const openCard = (a: App, ref: ChatRef) => {
  const kept = a.store.threads.read(ref);
  const { open } = cardLine(kept);
  return open < 0 ? [] : (kept[open]!.actions ?? []).map((x) => x.kind);
};
const trustHash = (a: App, ref: ChatRef) =>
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
  fake.answer('tickets', [makeTicket({ stage: 'building', summary: 'coded', working: true })]);
  fakeClaude('turn');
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
});
