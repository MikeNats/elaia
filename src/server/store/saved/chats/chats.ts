import { existsSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { ChatLineSchema, type ChatLine, type ChatRef } from '@/shared';
import { appendLines, readLines } from '../jsonFiles';
import { projectKey, safeName } from '../folderNames';

export function chatsStore(root: string) {
  const file = (ref: ChatRef) =>
    path.join(root, 'threads', projectKey(ref.project), `${safeName(ref.thread)}.jsonl`);
  const read = (ref: ChatRef): ChatLine[] => readLines(file(ref), ChatLineSchema);
  return {
    file,
    read,
    // Every thread kept for a project, open tickets and closed ones.
    list(project: string): string[] {
      const dir = path.join(root, 'threads', projectKey(project));
      if (!existsSync(dir)) return [];
      return readdirSync(dir)
        .filter((name) => name.endsWith('.jsonl'))
        .map((name) => name.slice(0, -'.jsonl'.length));
    },
    append(ref: ChatRef, entries: ChatLine[]): void {
      appendLines(
        file(ref),
        entries.map((e) => JSON.stringify(e)),
      );
    },
    // A closed ticket's chat, once its copy is in the repo.
    remove(ref: ChatRef): void {
      rmSync(file(ref), { force: true });
    },
  };
}
