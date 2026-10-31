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
    // A changed file under the store root back to its thread, when its project is one of these.
    refOf(relativePath: string, projects: string[]): ChatRef | null {
      const [top, key, name, ...rest] = relativePath.split('/');
      if (top !== 'threads' || !key || !name?.endsWith('.jsonl') || rest.length > 0) return null;
      const project = projects.find((p) => projectKey(p) === key);
      return project ? { project, thread: name.slice(0, -'.jsonl'.length) } : null;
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
    // The last shown entries: what a new session needs to pick up the thread.
    tail(ref: ChatRef, count: number): ChatLine[] {
      return read(ref)
        .filter((e) => e.shown)
        .slice(-count);
    },
  };
}
