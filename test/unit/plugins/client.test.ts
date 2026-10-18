import { describe, expect, it } from 'vitest';
import { LONG_CALLS } from '@/contract';
import { callPlugin, handshake, pluginWorkflow } from '@/plugins';
import { fakePlugin } from '../../support/fakePlugin';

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
    expect(() => handshake(plugin)).toThrow(/could not start/);
  });

  it('learns what the plugin offers; a tool it does not offer turns that feature off', async () => {
    const fake = fakePlugin();
    fake.offer(['describe', 'tickets']);
    const shook = handshake(fake.plugin);
    expect([...shook.offers]).toEqual(['describe', 'tickets']);
    expect(shook.info.name).toBe('Fake tool');
    const workflow = pluginWorkflow(fake.plugin, shook);
    await expect(workflow.tokens('/repo')).resolves.toEqual([]);
    await expect(workflow.isInstalled('/repo')).resolves.toBe(true);
    // Only the handshake asked it anything.
    expect(fake.calls().map((c) => c.tool)).toEqual(['describe']);
  });
});

describe('long calls', () => {
  it('gives start-build the long time: the tool may wait for a dev server first', () => {
    expect(LONG_CALLS.has('start-build')).toBe(true);
  });
});
