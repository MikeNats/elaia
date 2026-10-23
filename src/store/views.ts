import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  ALL_CHATS,
  TicketSchema,
  threadKey,
  type ChatTokens,
  type ThreadRef,
  type Ticket,
} from '@/shared';
import { readJson, writeJson } from './files';
import { projectKey } from './keys';

const ViewsSchema = z.record(z.string(), TicketSchema);
const TokensSchema = z.object({
  in: z.number(),
  out: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  costUsd: z.number(),
});
const TokenFileSchema = z.record(z.string(), TokensSchema);
const PublishedSchema = z.array(z.string());

// What we saw last time per ticket. The tracker compares against it, even across restarts.
// Kept in `tickets/`; `views/` held an older ticket shape and goes after the first write.
export function viewsStore(root: string) {
  const file = (project: string) => path.join(root, 'tickets', `${projectKey(project)}.json`);
  const oldFile = (project: string) => path.join(root, 'views', `${projectKey(project)}.json`);
  return {
    read: (project: string): Record<string, Ticket> => readJson(file(project), ViewsSchema, {}),
    write: (project: string, views: Record<string, Ticket>) => {
      writeJson(file(project), views);
      rmSync(oldFile(project), { force: true });
    },
    // Only the old file is there: Elaia was just updated, and these tickets are not news.
    upgrading: (project: string) => existsSync(oldFile(project)) && !existsSync(file(project)),
    // The tickets the old file knew, by id: one that is gone now closed during the update.
    oldIds: (project: string): string[] =>
      Object.keys(readJson(oldFile(project), z.record(z.string(), z.unknown()), {})),
  };
}

const ZERO: ChatTokens = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0, costUsd: 0 };
const plus = (a: ChatTokens, b: ChatTokens): ChatTokens => ({
  in: a.in + b.in,
  out: a.out + b.out,
  cacheRead: a.cacheRead + b.cacheRead,
  cacheWrite: a.cacheWrite + b.cacheWrite,
  costUsd: a.costUsd + b.costUsd,
});

export function tokensStore(root: string) {
  const file = (project: string) => path.join(root, 'tokens', `${projectKey(project)}.json`);
  const read = (project: string): Record<string, ChatTokens> =>
    readJson(file(project), TokenFileSchema, {});
  return {
    read,
    add(ref: ThreadRef, t: ChatTokens): void {
      const all = read(ref.project);
      // The project total starts from what the chats hold now, the first time.
      const chats = Object.entries(all).filter(([k]) => k !== ALL_CHATS);
      const total = all[ALL_CHATS] ?? chats.map(([, v]) => v).reduce(plus, ZERO);
      all[ref.thread] = plus(all[ref.thread] ?? ZERO, t);
      all[ALL_CHATS] = plus(total, t);
      writeJson(file(ref.project), all);
    },
    // Clear: this chat counts again from zero. The usage log keeps every turn.
    clear(ref: ThreadRef): void {
      const all = read(ref.project);
      if (!(ref.thread in all)) return;
      delete all[ref.thread];
      writeJson(file(ref.project), all);
    },
  };
}

// Threads already written into their repo. Written once, never again.
export function publishedStore(root: string) {
  const file = path.join(root, 'published.json');
  const list = () => readJson(file, PublishedSchema, []);
  return {
    has: (ref: ThreadRef) => list().includes(threadKey(ref)),
    mark: (ref: ThreadRef) => writeJson(file, [...new Set([...list(), threadKey(ref)])]),
  };
}
