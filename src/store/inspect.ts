import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { InspectSavedSchema, type InspectSaved, type ThreadRef } from '@/shared';
import { readJson, writeJson } from './files';
import { projectKey, safeName } from './keys';

const EMPTY: InspectSaved = InspectSavedSchema.parse({});

// Inspect's own record per ticket chat: the switch, the moments, your comments and the map.
export function inspectStore(root: string) {
  const base = (ref: ThreadRef) =>
    path.join(root, 'inspect', projectKey(ref.project), safeName(ref.thread));
  const file = (ref: ThreadRef) => `${base(ref)}.json`;
  // While this file exists, the chat's Build turn waits at each tool call (a hook reads it).
  const pauseFile = (ref: ThreadRef) => `${base(ref)}.pause`;
  const get = (ref: ThreadRef): InspectSaved => readJson(file(ref), InspectSavedSchema, EMPTY);
  return {
    get,
    remove(ref: ThreadRef): void {
      rmSync(file(ref), { force: true });
      rmSync(pauseFile(ref), { force: true });
    },
    // Changes some fields and keeps the rest. Returns what is kept now.
    update(ref: ThreadRef, change: (now: InspectSaved) => Partial<InspectSaved>): InspectSaved {
      const now = get(ref);
      const next = { ...now, ...change(now) };
      writeJson(file(ref), next);
      return next;
    },
    pauseFile,
    paused: (ref: ThreadRef) => existsSync(pauseFile(ref)),
    setPause(ref: ThreadRef, on: boolean): void {
      if (!on) return rmSync(pauseFile(ref), { force: true });
      mkdirSync(path.dirname(pauseFile(ref)), { recursive: true });
      writeFileSync(pauseFile(ref), '');
    },
  };
}
