import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { projectDocs, chatDoc, type Doc } from '@/server/services/memory/search';
import { ChatLineSchema, type ChatLine } from '@/shared';
import type { Store } from '@/server/store/saved';
import { chatsDir } from './places';

export interface MemoryProject {
  path: string;
  // The workflow tool's docs folder.
  docsDir: string | null;
}

function readThreadFile(file: string): ChatLine[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((line) => {
      try {
        const parsed = ChatLineSchema.safeParse(JSON.parse(line));
        return parsed.success ? [parsed.data] : [];
      } catch {
        return [];
      }
    });
}

// Chat files in the repo's .elaia/chats/, by chat name.
function repoThreads(project: MemoryProject): Map<string, string> {
  const dir = chatsDir(project.path);
  if (!existsSync(dir)) return new Map();
  const files = readdirSync(dir).filter((name) => name.endsWith('.jsonl'));
  return new Map(files.map((name) => [name.slice(0, -'.jsonl'.length), path.join(dir, name)]));
}

// One chat: this machine's copy when there is one (it is newer), else the repo's.
export function readChat(store: Store, project: MemoryProject, thread: string): ChatLine[] {
  const local = store.threads.read({ project: project.path, thread });
  if (local.length > 0) return local;
  const file = repoThreads(project).get(thread);
  return file ? readThreadFile(file) : [];
}

// Everything Elaia remembers about a project: written docs, then every chat.
export function memoryDocs(store: Store, project: MemoryProject): Doc[] {
  const names = new Set([...store.threads.list(project.path), ...repoThreads(project).keys()]);
  const chats = [...names].map((thread) =>
    chatDoc({ project: project.path, thread }, readChat(store, project, thread)),
  );
  return [...projectDocs(project), ...chats];
}
