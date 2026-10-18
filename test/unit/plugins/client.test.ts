import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { callPlugin, type PluginCommand } from '@/plugins';

const FAKE = fileURLToPath(new URL('../../fixtures/fake-plugin.mjs', import.meta.url));
const plugin = (env: Record<string, string>): PluginCommand => ({
  id: 'fake',
  command: process.execPath,
  args: [FAKE],
  env,
});
const answer = (body: object) => JSON.stringify({ contract: 1, ...body });

describe('callPlugin', () => {
  it('sends one JSON request on stdin and returns the checked result', async () => {
    const log = path.join(mkdtempSync(path.join(tmpdir(), 'elaia-plugin-')), 'log');
    const p = plugin({
      FAKE_PLUGIN_ANSWER: answer({ ok: true, result: { installed: true } }),
      FAKE_PLUGIN_LOG: log,
    });
    await expect(callPlugin(p, '/repo', 'detect')).resolves.toEqual({ installed: true });
    expect(JSON.parse(readFileSync(log, 'utf8'))).toEqual({
      contract: 1,
      call: 'detect',
      project: '/repo',
      args: {},
    });
  });

  it("shows the plugin's own error words", async () => {
    const p = plugin({ FAKE_PLUGIN_ANSWER: answer({ ok: false, error: 'glafka is missing' }) });
    await expect(callPlugin(p, '/repo', 'tickets')).rejects.toThrow('glafka is missing');
  });

  it('names the call when the answer is not JSON, with what the plugin printed', async () => {
    const p = plugin({ FAKE_PLUGIN_ANSWER: 'oops', FAKE_PLUGIN_STDERR: 'it broke' });
    await expect(callPlugin(p, '/repo', 'tickets')).rejects.toThrow(
      /fake plugin did not answer tickets with JSON: it broke/,
    );
  });

  it('refuses an answer in the wrong shape, naming the call', async () => {
    const p = plugin({ FAKE_PLUGIN_ANSWER: answer({ ok: true, result: { installed: 'yes' } }) });
    await expect(callPlugin(p, '/repo', 'detect')).rejects.toThrow(
      /fake plugin answered detect in a shape Elaia cannot read/,
    );
  });

  it('says when the plugin command is not there', async () => {
    const p = { ...plugin({}), command: '/nowhere/plugin' };
    await expect(callPlugin(p, '/repo', 'detect')).rejects.toThrow(/was not found/);
  });
});
