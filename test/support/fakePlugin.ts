import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PluginCommand } from '@/server/services/tools/plugin';

const FAKE = fileURLToPath(new URL('../fixtures/fake-mcp-plugin.mjs', import.meta.url));

// What the fake plugin says about itself, unless a test answers describe itself.
export const FAKE_INFO = {
  id: 'faketool',
  name: 'Fake tool',
  watch: { dir: '.faketool', files: 'state\\.json$' },
  worktreesDir: '.worktrees',
  docsDir: 'docs/faketool',
  lockedFiles: ['.faketool/**'],
  lockedOutsideMain: ['.faketool.json'],
  allowedTools: ['Bash(faketool:*)'],
  blocked: {
    planning: ['Bash(faketool plan *)'],
    creating: ['Bash(faketool create *)'],
    shared: ['Bash(faketool sweep *)'],
    pushing: ['Bash(faketool push *)'],
    building: ['Bash(faketool build *)'],
    closing: ['Bash(faketool close *)', 'Bash(faketool cancel *)'],
    otherTicket: ['Bash(faketool * {id})'],
  },
  chatRules: 'Run faketool as `faketool …`.',
  newTicketRules: 'One ticket: run `faketool create "<idea>"`.',
  planFile: 'docs/faketool/{id}/plan.md',
  stages: [],
};

export interface FakeCall {
  tool: string;
  project: string;
  args: Record<string, unknown>;
}

// A fake plugin with its own answer folder: answer, fail, offer, mode (test modes), starts (each
// process it started) and slow (one tool answers late).
export function fakePlugin(id = 'faketool') {
  const dir = mkdtempSync(path.join(tmpdir(), 'elaia-fake-plugin-'));
  const write = (name: string, text: string) => writeFileSync(path.join(dir, name), text);
  write('describe.json', JSON.stringify({ ...FAKE_INFO, id }));
  const plugin: PluginCommand = {
    id,
    command: process.execPath,
    args: [FAKE],
    env: { FAKE_PLUGIN_DIR: dir },
  };
  return {
    dir,
    plugin,
    answer: (tool: string, result: unknown) => write(`${tool}.json`, JSON.stringify(result)),
    fail: (tool: string, words: string) => write(`${tool}.error`, words),
    raw: (tool: string, text: string) => write(`${tool}.raw`, text),
    offer: (tools: string[]) => write('offers.json', JSON.stringify(tools)),
    mode: (name: 'stay' | 'silent' | 'crash' | 'quit', words = '') => write(name, words),
    starts(): { pid: number; cwd: string }[] {
      const log = path.join(dir, 'starts.log');
      if (!existsSync(log)) return [];
      return readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as { pid: number; cwd: string });
    },
    slow: (tool: string, ms: number) => write(`${tool}.delay`, String(ms)),
    calls(): FakeCall[] {
      const log = path.join(dir, 'calls.log');
      if (!existsSync(log)) return [];
      return readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as FakeCall);
    },
  };
}

// A store with this plugin already given to Elaia, as if you typed its command in a chat.
export function withPlugin<S extends { plugins: { add(p: PluginCommand): void } }>(
  store: S,
  plugin: PluginCommand,
): S {
  store.plugins.add(plugin);
  return store;
}
