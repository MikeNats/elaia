import path from 'node:path';
import { z } from 'zod';
import { chatKey, type ChatRef } from '@/shared';
import { readJson, writeJson } from './files';

// A chat's ask to change one setting. One per chat: a new ask takes the old one's place.
const AskSchema = z.object({
  project: z.string(),
  thread: z.string(),
  key: z.string(),
  value: z.string(),
  at: z.string(),
});
export type Ask = z.infer<typeof AskSchema>;

export function asksStore(root: string) {
  const file = path.join(root, 'asks.json');
  const all = () => readJson(file, z.record(z.string(), AskSchema), {});
  return {
    get: (ref: ChatRef): Ask | null => all()[chatKey(ref)] ?? null,
    set: (ref: ChatRef, ask: Omit<Ask, 'project' | 'thread'>) =>
      writeJson(file, { ...all(), [chatKey(ref)]: { ...ref, ...ask } }),
    clear: (ref: ChatRef) => {
      const rest = { ...all() };
      delete rest[chatKey(ref)];
      writeJson(file, rest);
    },
    list: (): Ask[] => Object.values(all()),
  };
}
