import path from 'node:path';
import { InspectSavedSchema, type InspectSaved, type ThreadRef } from '@/shared';
import { readJson, writeJson } from './files';
import { projectKey, safeName } from './keys';

const EMPTY: InspectSaved = InspectSavedSchema.parse({});

// Inspect's own record per ticket chat: the switch, the moments, your comments and the map.
export function inspectStore(root: string) {
  const file = (ref: ThreadRef) =>
    path.join(root, 'inspect', projectKey(ref.project), `${safeName(ref.thread)}.json`);
  const get = (ref: ThreadRef): InspectSaved => readJson(file(ref), InspectSavedSchema, EMPTY);
  return {
    get,
    // Changes some fields and keeps the rest. Returns what is kept now.
    update(ref: ThreadRef, change: (now: InspectSaved) => Partial<InspectSaved>): InspectSaved {
      const now = get(ref);
      const next = { ...now, ...change(now) };
      writeJson(file(ref), next);
      return next;
    },
  };
}
