import path from 'node:path';
import { z } from 'zod';
import { ALL_CHATS, type ChatTokens, type ChatRef } from '@/shared';
import { readJson, writeJson } from '../jsonFiles';
import { projectKey } from '../folderNames';

const TokensSchema = z.object({
  in: z.number(),
  out: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  costUsd: z.number(),
});
const TokenFileSchema = z.record(z.string(), TokensSchema);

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
    add(ref: ChatRef, t: ChatTokens): void {
      const all = read(ref.project);
      // The project total starts from what the chats hold now, the first time.
      const chats = Object.entries(all).filter(([k]) => k !== ALL_CHATS);
      const total = all[ALL_CHATS] ?? chats.map(([, v]) => v).reduce(plus, ZERO);
      all[ref.thread] = plus(all[ref.thread] ?? ZERO, t);
      all[ALL_CHATS] = plus(total, t);
      writeJson(file(ref.project), all);
    },
    // Clear: this chat counts again from zero. The usage log keeps every turn.
    clear(ref: ChatRef): void {
      const all = read(ref.project);
      if (!(ref.thread in all)) return;
      delete all[ref.thread];
      writeJson(file(ref.project), all);
    },
  };
}
