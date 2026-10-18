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
