import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App } from '@/server/app';
import type { Settings } from '@/server/store/settings';
import { createStore } from '@/server/store/saved';
import { epicChat, MAIN_CHAT } from '@/shared';
import { FAKE_CLAUDE, fakeClaude } from '../../../../support/fakeClaude';
import { fakePlugin, withPlugin } from '../../../../support/fakePlugin';
import { makeTicket } from '../../../../support/ticket';

// A tool that gives its ticket chats a code map: a server that only reads, a block, and rules.
const TOOLS = {
  servers: { 'map-tool': { command: '/tools/map', args: ['--read-only'] } },
  readOnly: ['map-tool'],
  hooks: [{ matcher: 'Grep', command: 'echo use the map >&2; exit 2' }],
  rules: 'Read the code through the map tool.',
};

type Hook = { matcher: string; hooks: { command: string }[] };

describe('the tools a workflow tool gives its ticket chats', { timeout: 20_000 }, () => {
  let project: string;
  let fake: ReturnType<typeof fakePlugin>;
  let claude: ReturnType<typeof fakeClaude>;
  let made: App[] = [];

  async function start() {
    const settings: Settings = { plugins: [], claudePath: FAKE_CLAUDE, allowedTools: [] };
    const a = createApp({
      store: withPlugin(
        createStore(mkdtempSync(path.join(tmpdir(), 'elaia-tools-store-'))),
        fake.plugin,
      ),
      settings: () => settings,
      post: () => undefined,
      notify: () => undefined,
      now: () => new Date().toISOString(),
    });
    made.push(a);
    await a.addProject(project);
    return a;
  }

  const args = () => claude.calls()[0]?.args ?? [];
  const flag = (name: string) => (args().includes(name) ? args()[args().indexOf(name) + 1] : null);
  const preToolUse = () =>
    (JSON.parse(flag('--settings') ?? '{}') as { hooks: { PreToolUse: Hook[] } }).hooks.PreToolUse;

  beforeEach(() => {
    project = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-tools-project-')));
    fake = fakePlugin();
    fake.answer('detect', { installed: true });
    fake.answer('tickets', [makeTicket()]);
    fake.answer('chat-tools', TOOLS);
    claude = fakeClaude('turn');
  });
  afterEach(async () => {
    await Promise.all(made.map((a) => a.dispose()));
    made = [];
  });

  it('a ticket chat starts with the servers, the hooks and the rules, for its own folder', async () => {
    const a = await start();
    await a.send({ project, thread: makeTicket().id }, 'how far?');
    expect(JSON.parse(flag('--mcp-config') ?? 'null')).toEqual({ mcpServers: TOOLS.servers });
    expect(flag('--append-system-prompt')).toContain(TOOLS.rules);
    const grep = preToolUse().find((h) => h.matcher === 'Grep');
    expect(grep?.hooks[0]?.command).toBe(TOOLS.hooks[0]!.command);
    const asked = fake.calls().find((c) => c.tool === 'chat-tools');
    expect(asked?.args).toEqual({ folder: project });
  });

  // While a coder owns the files, MCP tools are blocked: a server that only reads still works.
  it('the read-only block lets the tool’s read-only servers through, and no other', async () => {
    const a = await start();
    await a.send({ project, thread: makeTicket().id }, 'how far?');
    const readOnly = preToolUse().filter((h) => h.matcher.startsWith('mcp__'));
    expect(readOnly).toHaveLength(1);
    const blocks = new RegExp(readOnly[0]!.matcher);
    expect(blocks.test('mcp__map-tool__search_code')).toBe(false);
    expect(blocks.test('mcp__other__write_file')).toBe(true);
  });

  it('a free chat and an epic chat stay as they were', async () => {
    const a = await start();
    await a.send({ project, thread: MAIN_CHAT }, 'hello');
    expect(flag('--mcp-config')).toBeNull();
    claude = fakeClaude('turn');
    await a.send({ project, thread: epicChat('polish') }, 'hello');
    expect(flag('--mcp-config')).toBeNull();
    expect(fake.calls().some((c) => c.tool === 'chat-tools')).toBe(false);
  });

  it('a tool that gives no tools, or fails to say, still starts the ticket chat', async () => {
    fake.fail('chat-tools', 'no map here');
    const a = await start();
    await a.send({ project, thread: makeTicket().id }, 'how far?');
    expect(args().length).toBeGreaterThan(0);
    expect(flag('--mcp-config')).toBeNull();
    expect(preToolUse().map((h) => h.matcher)).toContain('mcp__.*');
  });
});
