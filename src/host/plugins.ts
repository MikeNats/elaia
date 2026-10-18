import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { PluginCommand } from '@/plugins';

// The plugins that ship inside Elaia: dist/plugins/<id>.cjs, run with VS Code's own runtime.
export function builtInPlugins(extensionPath: string): PluginCommand[] {
  const dir = path.join(extensionPath, 'dist', 'plugins');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith('.cjs'))
    .sort()
    .map((file) => ({
      id: file.slice(0, -'.cjs'.length),
      command: process.execPath,
      args: [path.join(dir, file)],
      env: { ELECTRON_RUN_AS_NODE: '1' },
    }));
}
