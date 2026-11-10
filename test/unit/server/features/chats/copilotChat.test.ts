import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type App } from '@/server/app';
import type { Settings } from '@/server/store/inMemory';
import { createStore } from '@/server/store/saved';
import { MAIN_CHAT, chatKey, type ToClient } from '@/shared';
import type { CopilotChoices } from '@/server/services/agents/acp/start/copilotChoices';
import type { AgentName } from '@/server/services/agents/start/findAgents';
import { FAKE_CLAUDE } from '../../../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../../../support/fakePlugin';

// The setting picks the agent: with "copilot", a chat runs on `copilot --acp` (here a fake).
const FAKE_COPILOT = path.resolve('test/fixtures/fake-acp-agent.mjs');
chmodSync(FAKE_COPILOT, 0o755);

describe('chats on Copilot', { timeout: 20_000 }, () => {
  let project: string;
  let log: string;
  let posted: ToClient[];
  let made: App[] = [];

  // `agents`: what this machine has. `choices`: Copilot's own lists. `out`: who is not logged
  // in; it can change, as when you log in.
  async function start(
    chatAgent?: 'claude' | 'copilot',
    found?: ('claude' | 'copilot')[],
    choices?: CopilotChoices,
    out?: Set<AgentName>,
  ) {
    const settings: Settings = {
      plugins: [],
      claudePath: FAKE_CLAUDE,
      allowedTools: [],
      copilotPath: FAKE_COPILOT,
      ...(chatAgent ? { chatAgent } : {}),
    };
    const fake = fakePlugin();
    fake.answer('detect', { installed: true });
    fake.answer('tickets', []);
    const a = createApp({
      store: withPlugin(
        createStore(mkdtempSync(path.join(tmpdir(), 'elaia-cop-store-'))),
        fake.plugin,
      ),
      settings: () => settings,
      post: (m) => posted.push(m),
      notify: () => undefined,
      now: () => new Date().toISOString(),
      ...(found ? { agents: () => found } : {}),
      ...(choices ? { copilotChoices: () => choices } : {}),
      ...(out ? { loggedIn: async (agent: AgentName) => !out.has(agent) } : {}),
    });
    made.push(a);
    await a.addProject(project);
    return a;
  }

  const lastModels = () => {
    const last = posted.filter((m) => m.type === 'snapshot').at(-1);
    return last?.type === 'snapshot' ? last.snapshot.models : undefined;
  };

  beforeEach(() => {
    project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-cop-project-')));
    log = path.join(project, 'prompts.log');
    vi.stubEnv('FAKE_ACP_LOG', log);
    posted = [];
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await Promise.all(made.map((a) => a.dispose()));
    made = [];
  });

  it("answers the main chat, with Elaia's rules at the start", async () => {
    const a = await start('copilot');
    await a.send({ project, thread: MAIN_CHAT }, 'hello');
    const thread = a.store.threads.read({ project, thread: MAIN_CHAT });
    expect(thread.map((l) => l.text)).toContain('Hello world.');
    expect(readFileSync(log, 'utf8')).toContain('hello');
  });

  it('shows no Claude models to pick', async () => {
    const a = await start('copilot');
    await a.refresh(project);
    expect(lastModels()).toEqual([]);
  });

  it('Claude, the default, still shows its models', async () => {
    const a = await start();
    await a.refresh(project);
    expect(lastModels()?.length).toBeGreaterThan(0);
  });

  const lastName = () => {
    const last = posted.filter((m) => m.type === 'snapshot').at(-1);
    return last?.type === 'snapshot' ? last.snapshot.agentName : undefined;
  };

  // A reply keeps the name of who wrote it, so a later switch does not rename old replies.
  it('names Copilot on the screen and on its replies', async () => {
    const a = await start('copilot');
    await a.send({ project, thread: MAIN_CHAT }, 'hello');
    expect(lastName()).toBe('Copilot');
    const reply = a.store.threads
      .read({ project, thread: MAIN_CHAT })
      .find((l) => l.kind === 'agent');
    expect(reply?.agent).toBe('Copilot');
  });

  it('names Claude, the default', async () => {
    const a = await start();
    await a.refresh(project);
    expect(lastName()).toBe('Claude');
  });

  const lastSnapshot = () => {
    const last = posted.filter((m) => m.type === 'snapshot').at(-1);
    return last?.type === 'snapshot' ? last.snapshot : undefined;
  };
  const main = () => ({ project, thread: MAIN_CHAT });
  const shownLines = (a: App) => a.store.threads.read(main()).map((l) => `${l.kind}: ${l.text}`);
  const LISTS: CopilotChoices = {
    models: [
      { id: 'default', label: 'Default' },
      { id: 'gpt-5.5', label: 'gpt-5.5' },
    ],
    efforts: [
      { id: 'default', label: 'Default' },
      { id: 'high', label: 'High' },
    ],
  };

  it('Copilot shows its own models and efforts in the chat bar', async () => {
    const a = await start('copilot', undefined, LISTS);
    await a.refresh(project);
    expect(lastSnapshot()?.models).toEqual(LISTS.models);
    expect(lastSnapshot()?.efforts).toEqual(LISTS.efforts);
  });

  // A model picked on Claude ("opus") would make Copilot fail to start.
  it('a model of the other agent is not sent', async () => {
    const a = await start('copilot', undefined, LISTS);
    a.store.models.set(main(), 'opus');
    await a.send(main(), 'hello');
    expect(readFileSync(log, 'utf8')).toContain('"argv":["--acp"]');
  });

  it('you never picked, and this machine has only Copilot: Copilot answers', async () => {
    const a = await start(undefined, ['copilot']);
    await a.send(main(), 'hello');
    expect(lastSnapshot()?.agentName).toBe('Copilot');
    expect(readFileSync(log, 'utf8')).toContain('hello');
  });

  it('it has both: nothing runs, and the main chat asks which one', async () => {
    const a = await start(undefined, ['claude', 'copilot']);
    await a.send(main(), 'hello');
    expect(shownLines(a).slice(-2)).toEqual([
      'you: hello',
      'progress: Pick who answers your chats first, in the right column: Claude or Copilot.',
    ]);
    const card = lastSnapshot()?.buttons?.[chatKey(main())];
    expect(card?.buttons).toEqual([
      { kind: 'pick-agent', label: 'Claude', value: 'claude' },
      { kind: 'pick-agent', label: 'Copilot', value: 'copilot' },
    ]);
  });

  it('it has neither: nothing runs, and the chat says what to install', async () => {
    const a = await start(undefined, []);
    await a.send(main(), 'hello');
    expect(shownLines(a).at(-1)).toBe(
      'progress: No agent was found on this machine. Install Claude Code (`claude`) or GitHub Copilot CLI (`copilot`), then reload the window.',
    );
  });

  const cardOf = () => lastSnapshot()?.buttons?.[chatKey(main())];
  const notLoggedIn = (name: string, command: string) =>
    `${name} was found, but it is not logged in. To log in, run this in a terminal: \`${command}\`, then press Check again.`;

  it('the only one found is not logged in: nothing runs, the main chat says how to log in', async () => {
    const a = await start(undefined, ['copilot'], undefined, new Set(['copilot']));
    await a.checkLogins();
    await a.send(main(), 'hello');
    expect(shownLines(a).slice(-2)).toEqual([
      'you: hello',
      'progress: Log in first: the right column says how.',
    ]);
    expect(cardOf()?.says).toEqual([notLoggedIn('Copilot', 'copilot login')]);
    expect(cardOf()?.buttons).toEqual([{ kind: 'check-login', label: 'Check again', value: '' }]);
    expect(existsSync(log)).toBe(false);
  });

  it('you log in, then press Check again: the card goes and it answers', async () => {
    const out = new Set<AgentName>(['copilot']);
    const a = await start(undefined, ['copilot'], undefined, out);
    await a.checkLogins();
    out.clear();
    await a.checkLogins();
    expect(cardOf()).toBeUndefined();
    await a.send(main(), 'hello');
    expect(readFileSync(log, 'utf8')).toContain('hello');
  });

  it('both found, one not logged in: the other answers, with no pick card', async () => {
    const a = await start(undefined, ['claude', 'copilot'], undefined, new Set(['claude']));
    await a.checkLogins();
    expect(lastSnapshot()?.agentName).toBe('Copilot');
    expect(cardOf()).toBeUndefined();
  });

  it('both found, neither logged in: one card says how to log in to each', async () => {
    const a = await start(
      undefined,
      ['claude', 'copilot'],
      undefined,
      new Set(['claude', 'copilot']),
    );
    await a.checkLogins();
    expect(cardOf()?.says).toEqual([
      notLoggedIn('Claude', 'claude auth login'),
      notLoggedIn('Copilot', 'copilot login'),
    ]);
  });

  it('your own pick is not logged in: the card names it, though the other one is', async () => {
    const a = await start('claude', ['claude', 'copilot'], undefined, new Set(['claude']));
    await a.checkLogins();
    expect(cardOf()?.says).toEqual([notLoggedIn('Claude', 'claude auth login')]);
  });

  it('your own setting wins, even with both on this machine', async () => {
    const a = await start('claude', ['claude', 'copilot']);
    await a.refresh(project);
    expect(lastSnapshot()?.agentName).toBe('Claude');
    expect(lastSnapshot()?.buttons?.[chatKey(main())]).toBeUndefined();
  });
});
