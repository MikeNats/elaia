import path from 'node:path';
import { inject } from 'vitest';
import type { PluginCommand } from '@/plugins';

// The built-in glafka plugin, running the glafka at `bin` (a fake one in most tests).
export function glafkaPlugin(bin: string): PluginCommand {
  return {
    id: 'glafka',
    command: process.execPath,
    args: [path.join(inject('pluginDir'), 'glafka.cjs')],
    // The fake glafka's folder too: each test's plugin is its own MCP server.
    env: { GLAFKA_BIN: bin, FAKE_GLAFKA_DIR: process.env.FAKE_GLAFKA_DIR ?? '' },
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
