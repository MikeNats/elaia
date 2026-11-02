import path from 'node:path';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import MiniSearch from 'minisearch';
import { type SearchHit, type ChatLine, type ChatRef, ChatLineSchema } from '@/shared';
import { elaiaDocs } from '@/server/store/epics';
import type { Store } from '@/server/store/saved';
import { chatsDir } from './elaiaFolder';

const LIMIT = 30;
const SNIPPET = 200;

// The line with the most search words (headings skipped), cut around the first word found.
function snippet(text: string, terms: string[]): string {
  const lower = terms.map((t) => t.toLowerCase());
  const lines = text.split('\n').filter((l) => l.trim() && !l.startsWith('#'));
  const score = (l: string) => lower.filter((t) => l.toLowerCase().includes(t)).length;
  const best = lines.reduce((a, b) => (score(b) > score(a) ? b : a), lines[0] ?? text);
  const flat = best.replace(/\s+/g, ' ').trim();
  const found = lower.map((t) => flat.toLowerCase().indexOf(t)).filter((i) => i >= 0);
  const start = Math.max(0, Math.min(...found, flat.length) - 60);
  const cut = flat.slice(start, start + SNIPPET);
  return `${start > 0 ? '…' : ''}${cut}${start + SNIPPET < flat.length ? '…' : ''}`;
}

// An in-memory index. It is rebuilt from the repos and threads, so it is never saved.
export function createSearch() {
  let index: MiniSearch<Doc> | null = null;
  let docs = new Map<string, Doc>();
  return {
    rebuild(all: Doc[]): void {
      index = new MiniSearch<Doc>({
        fields: ['title', 'text'],
        searchOptions: { prefix: true, fuzzy: 0.2, boost: { title: 2 } },
      });
      index.addAll(all);
      docs = new Map(all.map((d) => [d.id, d]));
    },
    query(text: string): SearchHit[] {
      if (!index || !text.trim()) return [];
      return index
        .search(text)
        .slice(0, LIMIT)
        .flatMap((result) => {
          const doc = docs.get(String(result.id));
          if (!doc) return [];
          return [
            {
              project: doc.project,
              path: doc.path,
              title: doc.title,
              snippet: snippet(doc.text, result.terms),
            },
          ];
        });
    },
  };
}

export interface Doc {
  id: string;
  project: string;
  // A file path, or `thread:<name>` for a chat thread.
  path: string;
  title: string;
  text: string;
}

const MAX_BYTES = 1024 * 1024;
// Installed skill copies are the same in every repo; audits are numbers, not words.
const SKIP_DIRS = new Set(['skills', 'node_modules']);
// Words people wrote: Markdown, and the epic files Elaia runs.
const wanted = (name: string) => name.endsWith('.md') || name === 'epic.json';

function walk(dir: string, want: (name: string) => boolean = wanted): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    // A link could point anywhere on the machine; search reads only real files here.
    if (e.isSymbolicLink()) return [];
    if (e.isDirectory()) return SKIP_DIRS.has(e.name) ? [] : walk(full, want);
    return want(e.name) && statSync(full).size <= MAX_BYTES ? [full] : [];
  });
}

// A docs folder counts only when no link sits between the project and it: every chat may read
// these docs without asking, and a link could point anywhere. The project itself may be a link.
export function insideProject(project: string, dir: string): boolean {
  if (!existsSync(dir)) return false;
  const rel = path.relative(project, dir);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return false;
  return realpathSync(dir) === path.join(realpathSync(project), rel);
}

const titleOf = (text: string, fallback: string) =>
  text.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? fallback;

// Every written doc in one project: the ticket tool's (specs, plans, decisions, the map)
// and Elaia's (epics).
export function projectDocs(project: { path: string; docsDir: string | null }): Doc[] {
  const roots = [project.docsDir, elaiaDocs(project.path)].filter((r): r is string => r !== null);
  return roots
    .filter((root) => insideProject(project.path, root))
    .flatMap((root) => walk(root))
    .map((file) => {
      const text = readFileSync(file, 'utf8');
      const rel = path.relative(project.path, file);
      return {
        id: `${project.path}::${rel}`,
        project: project.path,
        path: file,
        title: titleOf(text, rel),
        text,
      };
    });
}

// A chat thread as one document. Only what was shown: tool work stays out of search.
export function chatDoc(ref: ChatRef, entries: ChatLine[]): Doc {
  return {
    id: `${ref.project}::thread::${ref.thread}`,
    project: ref.project,
    path: `thread:${ref.thread}`,
    title: `Thread ${ref.thread}`,
    text: entries
      .filter((e) => e.shown)
      .map((e) => e.text)
      .join('\n'),
  };
}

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
