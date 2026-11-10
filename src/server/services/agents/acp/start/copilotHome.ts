import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ChatRef } from '@/shared';
import { projectKey, safeName } from '@/server/store/saved/files';

// Each Copilot chat gets its own config folder (COPILOT_HOME). Copilot writes there as it works.
export const COPILOT_FOLDER = 'copilot';
export const copilotHome = (root: string, ref: ChatRef): string =>
  path.join(root, COPILOT_FOLDER, projectKey(ref.project), safeName(ref.thread));

// No sandbox of Copilot's own: a sandbox cannot start inside Elaia's lock, which keeps the files.
export function writeSettings(home: string): void {
  mkdirSync(home, { recursive: true });
  writeFileSync(path.join(home, 'settings.json'), '{}');
}
