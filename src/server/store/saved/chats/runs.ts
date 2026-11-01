import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ChatRef } from '@/shared';
import { projectKey, safeName } from '../folderNames';

// One small mark per run Elaia already told you about: only the file's name counts. Older
// folders hold whole log copies and a chat.log; a copy still counts as a mark.
export function runsStore(root: string) {
  const dir = (ref: ChatRef) =>
    path.join(root, 'raw', projectKey(ref.project), safeName(ref.thread));
  return {
    dir,
    // A closed ticket's marks, all of them.
    remove(ref: ChatRef): void {
      rmSync(dir(ref), { recursive: true, force: true });
    },
    // The keys of the runs marked for this chat so far.
    keys(ref: ChatRef): string[] {
      const folder = dir(ref);
      if (!existsSync(folder)) return [];
      return readdirSync(folder)
        .filter((f) => f.endsWith('.log') && f !== 'chat.log')
        .map((f) => f.slice(0, -'.log'.length));
    },
    // Marks a run once, by its key. Returns false when it was already marked.
    mark(ref: ChatRef, key: string): boolean {
      const target = path.join(dir(ref), `${safeName(key)}.log`);
      if (existsSync(target)) return false;
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, '');
      return true;
    },
  };
}
