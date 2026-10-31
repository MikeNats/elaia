import path from 'node:path';
import { z } from 'zod';
import { chatKey, type ChatRef } from '@/shared';
import { dropKey, readJson, writeJson } from '../jsonFiles';

// Per thread: one agent session per folder, plus the tools you allowed.
const ThreadSessionsSchema = z.object({
  byFolder: z.record(z.string(), z.string()),
  allowed: z.array(z.string()),
});
const FileSchema = z.record(z.string(), ThreadSessionsSchema);
type ThreadSessions = z.infer<typeof ThreadSessionsSchema>;

export function sessionsStore(root: string) {
  const file = path.join(root, 'sessions.json');
  const all = () => readJson(file, FileSchema, {});
  const one = (ref: ChatRef): ThreadSessions =>
    all()[chatKey(ref)] ?? { byFolder: {}, allowed: [] };
  const save = (ref: ChatRef, value: ThreadSessions) =>
    writeJson(file, { ...all(), [chatKey(ref)]: value });

  return {
    get(ref: ChatRef, folder: string): string | null {
      return one(ref).byFolder[folder] ?? null;
    },
    set(ref: ChatRef, folder: string, sessionId: string): void {
      const current = one(ref);
      save(ref, { ...current, byFolder: { ...current.byFolder, [folder]: sessionId } });
    },
    // A session that can no longer be resumed. The next turn starts a fresh one.
    forget(ref: ChatRef, folder: string): void {
      const current = one(ref);
      const byFolder = { ...current.byFolder };
      delete byFolder[folder];
      save(ref, { ...current, byFolder });
    },
    allowed(ref: ChatRef): string[] {
      return one(ref).allowed;
    },
    allow(ref: ChatRef, rule: string): void {
      const current = one(ref);
      if (!current.allowed.includes(rule))
        save(ref, { ...current, allowed: [...current.allowed, rule] });
    },
    // Every session and allowed tool of one chat.
    remove: (ref: ChatRef) => dropKey(file, FileSchema, chatKey(ref)),
  };
}
