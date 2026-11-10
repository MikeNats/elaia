import path from 'node:path';
import { existsSync } from 'node:fs';
import { type Ticket, type ChatRef, chatKey } from '@/shared';
import type { Uses } from '@/server/store/inMemory';

// How many refreshes in a row found a ticket's folder missing, by thread key, per app.
const looks = new WeakMap<object, Map<string, number>>();

const looksOf = (app: Uses<never>) => {
  const seen = looks.get(app) ?? new Map<string, number>();
  looks.set(app, seen);
  return seen;
};

// A worktree deleted by hand, not by the tool, leaves its ticket open for ever. It counts as gone
// on two refreshes in a row, so a close still running is not caught half-way. It rings once.
export function lookForGoneWorktrees(app: Uses<'deps'>, project: string, tickets: Ticket[]): void {
  const seen = looksOf(app);
  for (const t of tickets) {
    const ref = { project, thread: t.id };
    const key = chatKey(ref);
    if (!t.worktree || existsSync(path.resolve(project, t.worktree))) {
      seen.delete(key);
      continue;
    }
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    if (count === 2) app.deps.notify(`${t.title ?? t.id}: its worktree folder is gone.`, ref);
  }
}

export const worktreeGone = (app: Uses<never>, ref: ChatRef) =>
  (looksOf(app).get(chatKey(ref)) ?? 0) >= 2;
