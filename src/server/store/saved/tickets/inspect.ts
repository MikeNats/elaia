import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { InspectSavedSchema, type InspectSaved, type ChatRef } from '@/shared';
import { readJson, writeJson } from '../jsonFiles';
import { projectKey, safeName } from '../folderNames';

const EMPTY: InspectSaved = InspectSavedSchema.parse({});

// Inspect's own record per ticket chat: the switch, the moments, your comments and the map.
export function inspectStore(root: string) {
  const base = (ref: ChatRef) =>
    path.join(root, 'inspect', projectKey(ref.project), safeName(ref.thread));
  const file = (ref: ChatRef) => `${base(ref)}.json`;
  // While this file exists, the chat's Build turn waits at each tool call (a hook reads it).
  const pauseFile = (ref: ChatRef) => `${base(ref)}.pause`;
  const get = (ref: ChatRef): InspectSaved => readJson(file(ref), InspectSavedSchema, EMPTY);
  return {
    get,
    remove(ref: ChatRef): void {
      rmSync(file(ref), { force: true });
      rmSync(pauseFile(ref), { force: true });
    },
    // Changes some fields and keeps the rest. Returns what is kept now.
    update(ref: ChatRef, change: (now: InspectSaved) => Partial<InspectSaved>): InspectSaved {
      const now = get(ref);
      const next = { ...now, ...change(now) };
      writeJson(file(ref), next);
      return next;
    },
    pauseFile,
    paused: (ref: ChatRef) => existsSync(pauseFile(ref)),
    setPause(ref: ChatRef, on: boolean): void {
      if (!on) return rmSync(pauseFile(ref), { force: true });
      mkdirSync(path.dirname(pauseFile(ref)), { recursive: true });
      writeFileSync(pauseFile(ref), '');
    },
  };
}
