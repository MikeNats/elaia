import os from 'node:os';
import path from 'node:path';
import type { AppState } from '@/server/store/inMemory';

// Elaia's own files and code, VS Code's settings, and the agents' settings in your home. A hook
// added to an agent's settings would run in your own sessions, with no lock.
export function ownPaths(app: AppState): string[] {
  const home = os.homedir();
  return [
    app.deps.store.root,
    ...(app.deps.lockAlso ?? []),
    path.join(home, '.claude', 'settings.json'),
    path.join(home, '.copilot', 'config.json'),
    path.join(home, '.copilot', 'mcp-config.json'),
  ];
}
