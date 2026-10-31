import path from 'node:path';
import { existsSync } from 'node:fs';
import { z } from 'zod';
import { chatKey, type ChatRef } from '@/shared';
import { dropKey, readJson, writeJson } from '../jsonFiles';

const SeenSchema = z.record(z.string(), z.string());

// When you last looked at each thread, so new messages since then can show a dot.
export function seenStore(root: string) {
  const file = path.join(root, 'seen.json');
  const all = () => readJson(file, SeenSchema, {});
  return {
    // False until Elaia has saved once: then nothing counts as new yet.
    exists: () => existsSync(file),
    get: (ref: ChatRef): string | null => all()[chatKey(ref)] ?? null,
    all,
    remove: (ref: ChatRef) => dropKey(file, SeenSchema, chatKey(ref)),
    mark: (refs: ChatRef[], at: string) =>
      writeJson(file, { ...all(), ...Object.fromEntries(refs.map((r) => [chatKey(r), at])) }),
  };
}
