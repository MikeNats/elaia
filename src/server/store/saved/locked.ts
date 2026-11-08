import path from 'node:path';
import { z } from 'zod';
import { readJson, writeJson } from './files';

// Each project's paths no agent may write, as its tool last listed them.
const FileSchema = z.record(z.string(), z.array(z.string()));

export function lockedStore(root: string) {
  const file = path.join(root, 'locked.json');
  const all = () => readJson(file, FileSchema, {});
  return {
    get: (project: string): string[] => all()[project] ?? [],
    set: (project: string, paths: string[]) => writeJson(file, { ...all(), [project]: paths }),
  };
}
