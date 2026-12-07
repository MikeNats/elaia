import { existsSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App } from '@/server/app';
import type { Settings } from '@/server/store/settings';
import { createStore } from '@/server/store/saved';
import { isPlainChat, isReservedChat, MAIN_CHAT, type ChatRef, type ToClient } from '@/shared';
import { FAKE_CLAUDE, fakeClaude } from '../../../../support/fakeClaude';
import { fakePlugin, FAKE_INFO, withPlugin } from '../../../../support/fakePlugin';
import { makeTicket } from '../../../../support/ticket';

describe('a plain chat from the + button', { timeout: 20_000 }, () => {
  let project: string;
  let fake: ReturnType<typeof fakePlugin>;
  let claude: ReturnType<typeof fakeClaude>;
  let posted: ToClient[];
  let made: App[] = [];

  async function start() {
    const settings: Settings = { plugins: [], claudePath: FAKE_CLAUDE, allowedTools: [] };
    const a = createApp({
      store: withPlugin(
        createStore(mkdtempSync(path.join(tmpdir(), 'elaia-plain-store-'))),
        fake.plugin,
      ),
      settings: () => settings,
      post: (m) => posted.push(m),
      notify: () => undefined,
      now: () => new Date().toISOString(),
    });
    made.push(a);
    await a.addProject(project);
    return a;
  }

  const rows = () => {
    const last = posted.filter((m) => m.type === 'snapshot').at(-1);
    return last?.type === 'snapshot' ? (last.snapshot.projects[0]?.chats ?? []) : [];
  };
  const prompts = () => claude.calls().map((c) => c.text ?? c.stdin);
  const said = (a: App, ref: ChatRef) => a.store.threads.read(ref).filter((e) => e.shown);

  beforeEach(() => {
    project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-plain-project-')));
    posted = [];
    fake = fakePlugin();
    fake.answer('detect', { installed: true });
    fake.answer('tickets', []);
    claude = fakeClaude('turn');
  });
  afterEach(async () => {
    await Promise.all(made.map((a) => a.dispose()));
    made = [];
  });

  it('a rename sticks: the row and the tab show the new name; blank or too long changes nothing', async () => {
    const a = await start();
    const ref = a.newChat(project);
    await a.send(ref, 'why is the map slow on a phone');
    a.renameChat(ref, '  Map speed  ');
    expect(rows()).toEqual([{ thread: ref.thread, title: 'Map speed' }]);
    a.renameChat(ref, '   ');
    a.renameChat(ref, 'x'.repeat(81));
    expect(rows().at(-1)?.title).toBe('Map speed');
    // Saved as a hidden line: nothing shows in the chat, and the agent never sees it.
    expect(said(a, ref).map((e) => e.text)).not.toContain('Map speed');
    expect(a.store.threads.read(ref).filter((e) => e.kind === 'renamed')).toHaveLength(1);
  });

  it('a rename of a ticket or the project chat changes nothing', async () => {
    const a = await start();
    a.renameChat({ project, thread: MAIN_CHAT }, 'mine');
    expect(
      a.store.threads.read({ project, thread: MAIN_CHAT }).some((e) => e.kind === 'renamed'),
    ).toBe(false);
  });

  it('opens with a new row, starts no Claude, and says nothing in the chat', async () => {
    const a = await start();
    const ref = a.newChat(project);
    expect(isPlainChat(ref.thread)).toBe(true);
    expect(rows()).toEqual([{ thread: ref.thread, title: 'New chat' }]);
    expect(said(a, ref)).toEqual([]);
    expect(claude.calls()).toEqual([]);
  });

  it('two chats made at once are two chats', async () => {
    const a = await start();
    const one = a.newChat(project);
    const two = a.newChat(project);
    expect(one.thread).not.toBe(two.thread);
    expect(rows()).toHaveLength(2);
  });

  it('takes its name from the first words of your first message', async () => {
    const a = await start();
    const ref = a.newChat(project);
    await a.send(ref, 'why is the map so slow on a very large project today');
    expect(rows()[0]?.title).toBe('why is the map so slow');
    await a.send(ref, 'and something else');
    expect(rows()[0]?.title).toBe('why is the map so slow');
  });

  it('talks to Claude in the repo, with the tool setup words', async () => {
    const a = await start();
    const ref = a.newChat(project);
    await a.send(ref, 'look into this');
    const call = claude.calls()[0]!;
    expect(realpathSync(call.cwd)).toBe(project);
    const args = call.args;
    const rules = args[args.indexOf('--append-system-prompt') + 1];
    expect(rules).toContain(FAKE_INFO.chatRules);
  });

  it('the word epic does not take away its tools', async () => {
    const a = await start();
    const ref = a.newChat(project);
    await a.send(ref, 'how is the epic going?');
    expect(claude.calls()[0]!.args.join(' ')).not.toContain('--tools');
  });

  it('close and push typed alone are words for Claude: there is no ticket here', async () => {
    const a = await start();
    const ref = a.newChat(project);
    await a.send(ref, 'close');
    expect(prompts().some((p) => p.includes('close'))).toBe(true);
  });

  it('a ticket you ask for here goes to its own chat, and this chat says so', async () => {
    const a = await start();
    const ref = a.newChat(project);
    fake.answer('tickets', [
      makeTicket({
        id: '2026-10-13-new-idea',
        title: 'new idea',
        stage: 'planning',
        started: false,
        specPath: null,
        planPath: null,
        created: new Date(Date.now() + 60_000).toISOString(),
      }),
    ]);
    await a.send(ref, 'make a ticket for this');
    await vi.waitFor(() =>
      expect(posted).toContainEqual({
        type: 'focus',
        ref: { project, thread: '2026-10-13-new-idea' },
      }),
    );
    const here = said(a, ref).map((e) => e.text);
    expect(here.some((t) => t.includes('goes on in its own chat'))).toBe(true);
    const main = said(a, { project, thread: MAIN_CHAT }).map((e) => e.text);
    expect(main.some((t) => t.includes('goes on in its own chat'))).toBe(false);
  });

  it('× removes the chat and its row, keeps a copy in the repo, and sends the page away', async () => {
    const a = await start();
    const ref = a.newChat(project);
    await a.send(ref, 'look into this');
    await vi.waitFor(() => expect(a.store.threads.read(ref).length).toBeGreaterThan(1));
    await vi.waitFor(() =>
      expect(posted.filter((m) => m.type === 'snapshot').length).toBeGreaterThan(0),
    );
    await a.deleteChat(ref);
    expect(a.store.threads.list(project)).not.toContain(ref.thread);
    expect(rows()).toEqual([]);
    expect(posted).toContainEqual({ type: 'closed', ref });
    const copy = path.join(project, '.elaia', 'chats', `${ref.thread}.jsonl`);
    expect(existsSync(copy)).toBe(true);
    expect(readFileSync(copy, 'utf8')).toContain('look into this');
  });

  it('× on a chat you never used just removes it', async () => {
    const a = await start();
    const ref = a.newChat(project);
    await a.deleteChat(ref);
    expect(rows()).toEqual([]);
    expect(existsSync(path.join(project, '.elaia', 'chats', `${ref.thread}.jsonl`))).toBe(false);
  });

  it('× while Claude answers is refused, and says why', async () => {
    const a = await start();
    const ref = a.newChat(project);
    claude.hang();
    void a.send(ref, 'a long question');
    await vi.waitFor(() => expect(claude.calls().length).toBe(1));
    await a.deleteChat(ref);
    expect(rows()).toHaveLength(1);
    expect(
      said(a, ref)
        .map((e) => e.text)
        .join(' '),
    ).toContain('Press Stop');
    a.stop(ref);
  });

  it('× never removes the main chat, an epic chat or a ticket chat', async () => {
    const a = await start();
    for (const thread of [MAIN_CHAT, 'epic-polish', '2026-10-13-add-csv-export']) {
      const ref = { project, thread };
      a.store.threads.append(ref, [
        { at: new Date().toISOString(), kind: 'you', text: 'hi', shown: true, source: 'chat' },
      ]);
      await a.deleteChat(ref);
      expect(a.store.threads.read(ref)).toHaveLength(1);
    }
  });

  it('a chat kept from before shows after a restart', async () => {
    const a = await start();
    const ref = a.newChat(project);
    await a.send(ref, 'remember me');
    await a.refresh(project);
    expect(rows()[0]).toEqual({ thread: ref.thread, title: 'remember me' });
  });

  it('a plain chat name can never be a ticket id', () => {
    expect(isReservedChat('chat-1')).toBe(true);
  });
});
