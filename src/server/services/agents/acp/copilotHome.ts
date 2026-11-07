import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ChatRef } from '@/shared';
import { projectKey, safeName } from '@/server/store/saved/files';

// Each Copilot chat gets its own config folder (COPILOT_HOME), so its sandbox rules are its own.
export const copilotHome = (root: string, ref: ChatRef): string =>
  path.join(root, 'copilot', projectKey(ref.project), safeName(ref.thread));

// Copilot reads these rules at start. Read-only: shell commands may read these folders and write
// nothing there, with no way out. Null: no sandbox.
export function writeSandbox(home: string, readOnlyDirs: string[] | null): void {
  const sandbox = readOnlyDirs && {
    enabled: true,
    addCurrentWorkingDirectory: false,
    allowBypass: false,
    userPolicy: { filesystem: { readonlyPaths: readOnlyDirs } },
  };
  mkdirSync(home, { recursive: true });
  writeFileSync(path.join(home, 'settings.json'), JSON.stringify(sandbox ? { sandbox } : {}));
}
