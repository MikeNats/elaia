import { homedir } from 'node:os';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LONG_CALLS } from '@/server/services/workflow/pluginCalls';
import { callPlugin } from '@/server/services/workflow/connect';
import { closePluginsBut, handshake } from '@/server/services/workflow/pluginInfo';
import { PluginEntrySchema, pluginWorkflow } from '@/server/services/workflow/pluginWorkflow';
import { fakePlugin } from '../../../../../support/fakePlugin';

describe('a plugin over MCP', () => {
  it('calls a tool with { project, args } and returns its checked result', async () => {
    const fake = fakePlugin();
    fake.answer('detect', { installed: true });
    await expect(callPlugin(fake.plugin, '/repo', 'detect')).resolves.toEqual({ installed: true });
    await expect(callPlugin(fake.plugin, '/repo', 'ticket', { id: 't1' })).resolves.toBeNull();
    expect(fake.calls()).toEqual([
      { tool: 'detect', project: '/repo', args: {} },
      { tool: 'ticket', project: '/repo', args: { id: 't1' } },
    ]);
  });

  it("shows the plugin's own words when a tool fails", async () => {
    const fake = fakePlugin();
    fake.fail('tickets', 'the tool is missing');
    await expect(callPlugin(fake.plugin, '/repo', 'tickets')).rejects.toThrow(
      'the tool is missing',
    );
  });

  it('refuses an answer in the wrong shape, or one that is not JSON, naming the call', async () => {
    const fake = fakePlugin();
    fake.answer('detect', { installed: 'yes' });
    fake.raw('tokens', 'oops');
    await expect(callPlugin(fake.plugin, '/repo', 'detect')).rejects.toThrow(
      /fake.*answered detect in a shape Elaia cannot read/,
    );
    await expect(callPlugin(fake.plugin, '/repo', 'tokens')).rejects.toThrow(
      /did not answer tokens with JSON/,
    );
  });

  it('says when the plugin will not start', async () => {
    const plugin = { ...fakePlugin().plugin, command: '/nowhere/plugin' };
    await expect(callPlugin(plugin, '/repo', 'detect')).rejects.toThrow(/could not start/);
    await expect(handshake(plugin)).rejects.toThrow(/could not start/);
  });

  it('learns what the plugin offers; a tool it does not offer turns that feature off', async () => {
    const fake = fakePlugin();
    fake.offer(['describe', 'tickets']);
    const shook = await handshake(fake.plugin);
    expect([...shook.offers]).toEqual(['describe', 'tickets']);
    expect(shook.info.name).toBe('Fake tool');
    const workflow = pluginWorkflow(fake.plugin, shook);
    await expect(workflow.tokens('/repo')).resolves.toEqual([]);
    // No detect: the plugin claims no repo.
    await expect(workflow.isInstalled('/repo')).resolves.toBe(false);
    // Only the handshake asked it anything.
    expect(fake.calls().map((c) => c.tool)).toEqual(['describe']);
  });

  it.each(['project', 'epic-x', 'todo-x~y', '../x', '-rf'])(
    'refuses %s as the id of a new ticket',
    async (id) => {
      const fake = fakePlugin();
      fake.answer('create', { id });
      const workflow = pluginWorkflow(fake.plugin, await handshake(fake.plugin));
      await expect(workflow.create('/repo', 'an idea')).rejects.toThrow(
        /answered create in a shape Elaia cannot read/,
      );
    },
  );

  it.each([
    ['none', /none is kept for a project with no workflow tool/],
    ['my tool', /not a safe id/],
    ['../x', /not a safe id/],
  ])('refuses a plugin that calls itself %s, and says why', async (id, why) => {
    const fake = fakePlugin(id);
    await expect(handshake(fake.plugin)).rejects.toThrow(why);
  });
});

describe('the handshake', () => {
  afterEach(() => void vi.useRealTimers());

  it('uses the kept-open connection, in your home folder, and never waits for an exit', async () => {
    const fake = fakePlugin();
    // The old handshake closed stdin and waited for the plugin to exit: this one never does.
    fake.mode('stay');
    const started = Date.now();
    const shook = await handshake(fake.plugin);
    expect(shook.info.name).toBe('Fake tool');
    expect(Date.now() - started).toBeLessThan(4_000);
    await callPlugin(fake.plugin, '/repo', 'tickets');
    expect(fake.starts()).toEqual([{ pid: expect.any(Number), cwd: homedir() }]);
  });

  it('shows what a plugin that will not start wrote on stderr', async () => {
    const fake = fakePlugin();
    fake.mode('crash', 'no config file at ~/.tool');
    await expect(handshake(fake.plugin)).rejects.toThrow(
      /could not start: .* It said: no config file at ~\/\.tool/,
    );
  });

  it('waits a minute before it tries a failed plugin again, unless you ask', async () => {
    const fake = fakePlugin();
    fake.mode('crash', 'broken');
    await expect(handshake(fake.plugin)).rejects.toThrow(/broken/);
    rmSync(path.join(fake.dir, 'crash'));
    await expect(handshake(fake.plugin)).rejects.toThrow(/broken/);
    expect(fake.starts()).toHaveLength(1);
    await expect(handshake(fake.plugin, true)).resolves.toMatchObject({
      info: { name: 'Fake tool' },
    });
    expect(fake.starts()).toHaveLength(2);
  });

  it('gives up on a plugin that never answers, after a minute', async () => {
    const fake = fakePlugin();
    fake.mode('silent');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const shook = handshake(fake.plugin);
    const failed = expect(shook).rejects.toThrow(/could not start: .*(60 seconds|timed out)/);
    await vi.advanceTimersByTimeAsync(61_000);
    await failed;
    // Its stop sends SIGTERM 2 s after its input ends, on these timers too: no plugin is left.
    await vi.advanceTimersByTimeAsync(5_000);
  });
});

describe('long calls', () => {
  it('gives start-work the long time: the tool may set up a database and a dev server first', () => {
    expect(LONG_CALLS.has('start-work')).toBe(true);
  });
});

describe('a plugin that left your list', () => {
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  it('stops, and the plugins still listed keep running', async () => {
    const kept = fakePlugin('kept');
    const gone = fakePlugin('gone');
    await callPlugin(kept.plugin, '/repo', 'detect');
    await callPlugin(gone.plugin, '/repo', 'detect');
    const [keptPid] = kept.starts().map((s) => s.pid);
    const [gonePid] = gone.starts().map((s) => s.pid);
    await closePluginsBut([kept.plugin]);
    await vi.waitFor(() => expect(alive(gonePid!)).toBe(false), { timeout: 5_000 });
    expect(alive(keptPid!)).toBe(true);
    await callPlugin(kept.plugin, '/repo', 'detect');
    expect(kept.starts()).toHaveLength(1);
  });

  it('is never stopped in the middle of its handshake: a typed one is saved only after', async () => {
    const typed = fakePlugin('typed');
    // Like many MCP servers, it exits the moment its stdin closes.
    typed.mode('quit');
    typed.slow('describe', 1_000);
    const shook = handshake(typed.plugin);
    await new Promise((r) => setTimeout(r, 300));
    // The 60 s refresh comes now, and the typed plugin is in no list yet.
    await closePluginsBut([]);
    await expect(shook).resolves.toMatchObject({ info: { name: 'Fake tool' } });
    expect(typed.starts()).toHaveLength(1);
  });
});

describe('a plugin in your settings', () => {
  it('may not use the id none, the pick for no tool', () => {
    expect(PluginEntrySchema.safeParse({ id: 'none', command: 'x' }).success).toBe(false);
    expect(PluginEntrySchema.safeParse({ id: 'mytool', command: 'x' }).success).toBe(true);
  });
});
