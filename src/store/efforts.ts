import path from 'node:path';
import { z } from 'zod';
import { threadKey, type ThreadRef } from '@/shared';
import { dropKey, readJson, writeJson } from './files';

const FileSchema = z.record(z.string(), z.string());

// The effort you picked for each chat. A chat with none uses the agent's default.
export function effortsStore(root: string) {
  const file = path.join(root, 'efforts.json');
  const all = () => readJson(file, FileSchema, {});
  return {
    all,
    remove: (ref: ThreadRef) => dropKey(file, FileSchema, threadKey(ref)),
    get: (ref: ThreadRef): string | null => all()[threadKey(ref)] ?? null,
    set: (ref: ThreadRef, effort: string) =>
      writeJson(file, { ...all(), [threadKey(ref)]: effort }),
  };
}
