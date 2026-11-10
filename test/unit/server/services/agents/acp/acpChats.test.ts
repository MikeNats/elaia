import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAcpChats } from '@/server/services/agents/acp/acpChats';
import { copilotHome } from '@/server/services/agents/acp/start/copilotHome';
import type { AgentChoice, ChatAgent } from '@/server/services/agents/chatAgent';
import { createStore, type Store } from '@/server/store/saved';
import type { ChatLine, ChatRef } from '@/shared';
import { debugFile } from '@/server/store/inRepo/elaiaFolder';

// The adapter, driven against a fake `copilot --acp` built with the same ACP library.
const FAKE = path.resolve('test/fixtures/fake-acp-agent.mjs');
chmodSync(FAKE, 0o755);

let store: Store;
let folder: string;
let shown: ChatLine[];
let log: string;
let made: ChatAgent[] = [];
const ref: ChatRef = { project: '/repos/shop', thread: '2026-11-04-csv' };
const RULES = 'ELAIA RULES: keep to this ticket.';

function chats() {
  const acp = createAcpChats();
  made.push(acp);
  return acp;
}

const deps = () => ({
  store,
  now: () => '2026-11-04T10:00:00Z',
  addLines: (_r: ChatRef, e: ChatLine[]) => shown.push(...e),
});

const ask = (acp: ChatAgent, prompt: string, agent: Partial<AgentChoice> = {}) =>
  acp.run(deps(), {
    ref,
    folder,
    text: prompt,
    prompt,
    agent: {
      kind: 'acp',
      bin: FAKE,
      permissionMode: 'default',
      allowedTools: [],
      readOnly: false,
      extraSystemPrompt: RULES,
      ...agent,
    },
  });

const said = () => shown.filter((l) => l.kind === 'agent').map((l) => l.text);
const sandboxOf = (home?: string) =>
  JSON.parse(readFileSync(path.join(home ?? '', 'settings.json'), 'utf8')).sandbox;
const prompts = (): {
  sessionId: string;
  text: string;
  argv: string[];
  agent?: string;
  home?: string;
  pid?: number;
}[] =>
  existsSync(log)
    ? readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l))
    : [];

beforeEach(() => {
  store = createStore(mkdtempSync(path.join(tmpdir(), 'elaia-acp-store-')));
  folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-acp-folder-')));
  log = path.join(folder, 'prompts.log');
  vi.stubEnv('FAKE_ACP_LOG', log);
  shown = [];
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(made.map((acp) => acp.closeAll()));
  made = [];
});

describe('the ACP adapter', { timeout: 20_000 }, () => {
  it("a read-only chat runs Copilot in its own home, inside Elaia's lock, with its own sandbox off", async () => {
    const blocked = mkdtempSync(path.join(tmpdir(), 'elaia-acp-blocked-'));
    await ask(chats(), 'hi', { readOnly: true, lock: { deny: [blocked], allow: [] } });
    expect(said()).toEqual(['Hello world.']);
    const home = prompts()[0]?.home;
    expect(home).toBe(copilotHome(store.root, ref));
    expect(sandboxOf(home)).toBeUndefined();
  });

  it('a chat with no coder has no sandbox', async () => {
    await ask(chats(), 'hi');
    expect(sandboxOf(prompts()[0]?.home)).toBeUndefined();
  });

  it('a coder starting (a new lock) starts a new program, in the same home', async () => {
    const acp = chats();
    await ask(acp, 'one', { lock: { deny: [], allow: [] } });
    const blocked = mkdtempSync(path.join(tmpdir(), 'elaia-acp-blocked-'));
    await ask(acp, 'two', { readOnly: true, lock: { deny: [blocked], allow: [] } });
    const [first, second] = prompts();
    expect(second?.pid).not.toBe(first?.pid);
    expect(second?.home).toBe(first?.home);
  });

  it('joins the pieces of an answer into one line, and keeps the session', async () => {
    await ask(chats(), 'hi');
    expect(said()).toEqual(['Hello world.']);
    expect(store.sessions.get(ref, folder)).toBe('fake-1');
  });

  it('HC-S: debug mode keeps every line in and out, as JSON, in the repo', async () => {
    const mine = { project: folder, thread: '2026-11-08-debug' };
    const agent = { kind: 'acp' as const, bin: FAKE, permissionMode: 'default' };
    const acp = chats();
    const turn = { ref: mine, folder, text: 'hi', prompt: 'hi' };
    await acp.run(deps(), {
      ...turn,
      agent: { ...agent, allowedTools: [], readOnly: false, debug: true },
    });
    const log = readFileSync(debugFile(folder, mine.thread), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as Record<string, { method?: string } | string>);
    expect(log.every((l) => l.from === 'copilot')).toBe(true);
    expect(log[0]).toMatchObject({ step: 'start' });
    const methods = (key: string) =>
      log.flatMap((l) => (typeof l[key] === 'object' && l[key]?.method ? [l[key].method] : []));
    expect(methods('sent')).toEqual(expect.arrayContaining(['initialize', 'session/prompt']));
    expect(methods('agent')).toContain('session/update');
  });

  it('debug mode off: no log', async () => {
    const mine = { project: folder, thread: '2026-11-08-quiet' };
    const agent = { kind: 'acp' as const, bin: FAKE, permissionMode: 'default' };
    await chats().run(deps(), {
      ...{ ref: mine, folder, text: 'hi', prompt: 'hi' },
      agent: { ...agent, allowedTools: [], readOnly: false },
    });
    expect(existsSync(debugFile(folder, mine.thread))).toBe(false);
  });

  it("sends Elaia's rules once, at the start of a new session", async () => {
    const acp = chats();
    await ask(acp, 'first');
    await ask(acp, 'second');
    const [first, second] = prompts();
    expect(first?.text).toContain(RULES);
    expect(second?.text).not.toContain(RULES);
    expect(second?.sessionId).toBe(first?.sessionId);
  });

  it('refuses a change while a coder owns the files', async () => {
    await ask(chats(), 'EDIT', { readOnly: true });
    expect(said()).toEqual(['Hello world. edit: no']);
  });

  it('lets a shell command run while a coder owns the files: the sandbox stops its writes', async () => {
    await ask(chats(), 'LOOK', { readOnly: true });
    expect(said()).toEqual(['Hello world. look: yes']);
  });

  it('starts with the model and effort you picked, and says the chat runs on Copilot', async () => {
    await ask(chats(), 'hi', { model: 'claude-opus-5.5', effort: 'high' });
    expect(prompts()[0]?.argv).toEqual([
      '--acp',
      '--model',
      'claude-opus-5.5',
      '--reasoning-effort',
      'high',
    ]);
    expect(prompts()[0]?.agent).toBe('copilot');
  });

  it('"default" sends no flag, and a new pick starts a new program', async () => {
    const acp = chats();
    await ask(acp, 'one', { model: 'default', effort: 'default' });
    await ask(acp, 'two', { model: 'gpt-5.5' });
    const [first, second] = prompts();
    expect(first?.argv).toEqual(['--acp']);
    expect(second?.argv).toEqual(['--acp', '--model', 'gpt-5.5']);
  });

  it('allows a change otherwise', async () => {
    await ask(chats(), 'EDIT');
    expect(said()).toEqual(['Hello world. edit: yes']);
  });

  it("stops a command that Elaia's deny rules name", async () => {
    await ask(chats(), 'RUN', { denyRules: ['Bash(git commit:*)'] });
    expect(said()).toEqual(['Hello world. run: no']);
  });

  it('HC6: No commit stops git commit here too', async () => {
    await ask(chats(), 'RUN', { noCommit: true });
    expect(said()).toEqual(['Hello world. run: no']);
  });

  it('a tool step is kept hidden, and lets the words before it out', async () => {
    await ask(chats(), 'TOOL');
    expect(shown.find((l) => l.kind === 'tool')).toMatchObject({
      text: 'read — Read a.ts',
      shown: false,
    });
  });

  it('loads a saved session again, and does not show its replay', async () => {
    store.sessions.set(ref, folder, 'fake-7');
    const result = await ask(chats(), 'hi');
    expect(result.resumeFailed).toBe(false);
    expect(said()).toEqual(['Hello world.']);
    expect(prompts()[0]?.sessionId).toBe('fake-7');
    expect(prompts()[0]?.text).not.toContain(RULES);
  });

  // A Claude session id, after you switched the chat to Copilot: start fresh, thread handed over.
  it('a saved session that will not load asks for a fresh start', async () => {
    store.sessions.set(ref, folder, 'claude-session');
    const result = await ask(chats(), 'hi');
    expect(result.resumeFailed).toBe(true);
    expect(store.sessions.get(ref, folder)).toBeNull();
  });

  it('a missing command says which setting to fix', async () => {
    await ask(chats(), 'hi', { bin: path.join(folder, 'no-such-agent') });
    expect(shown.at(-1)).toMatchObject({ kind: 'error' });
    expect(shown.at(-1)?.text).toContain('elaia.copilotPath');
  });

  it('Stop cancels the turn', async () => {
    const acp = chats();
    const running = ask(acp, 'SLOW');
    await vi.waitFor(() => expect(prompts()).toHaveLength(1));
    expect(acp.stop(ref)).toBe(true);
    await running;
    expect(shown.at(-1)).toMatchObject({ kind: 'progress', text: 'Stopped.' });
  });
});
