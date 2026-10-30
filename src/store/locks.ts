import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { free, hashOf, readLock, recentEnded, type Lock } from './lockRecord';

// While a turn runs, its window writes the time again this often, so the lock never looks old.
const REFRESH_MS = 30_000;

const remove = (f: string) => {
  try {
    unlinkSync(f);
  } catch {
    // Already gone.
  }
};

const save = (f: string, lock: Lock) => writeFileSync(f, JSON.stringify(lock));

// Only while the file is still this window's running turn: a lock another window took stays.
const refresh = (f: string) => () => {
  try {
    const lock = readLock(f);
    if (lock?.pid === process.pid && lock.endedAt === undefined)
      save(f, { ...lock, at: Date.now() });
  } catch {
    // A full or read-only disk: the next refresh tries again.
  }
};

// Ended records past their time go, so the folder does not grow.
function dropOld(dir: string): void {
  for (const name of readdirSync(dir)) {
    const f = path.join(dir, name);
    const lock = readLock(f);
    if (lock?.endedAt !== undefined && recentEnded(lock).length === 0) remove(f);
  }
}

// One agent per chat across every VS Code window. A turn holds a small file with its window's
// pid and a time, and its window writes the time again while the turn runs.
export function locksStore(root: string) {
  const dir = path.join(root, 'locks');
  const file = (key: string) =>
    path.join(dir, `${createHash('sha1').update(key).digest('hex')}.json`);
  // This window may hold one chat more than once (a retry, an Allow); it lets go at zero.
  const held = new Map<string, { count: number; timer: NodeJS.Timeout }>();
  // A turn of this chat runs now, in this window or a live one. An ended one never counts.
  const running = (key: string): boolean => {
    const lock = readLock(file(key));
    if (!lock || lock.endedAt !== undefined) return false;
    return lock.pid === process.pid ? held.has(key) : !free(lock);
  };
  return {
    // True when this window may run the chat now. `token`: the turn's tell token, kept as a hash.
    take(key: string, token?: string): boolean {
      const f = file(key);
      const old = readLock(f);
      if (!free(old)) return false;
      mkdirSync(dir, { recursive: true });
      const past = recentEnded(old);
      save(f, {
        pid: process.pid,
        at: Date.now(),
        ...(token ? { tell: hashOf(token) } : {}),
        ...(past.length > 0 ? { past } : {}),
      });
      const mine = held.get(key);
      if (mine) mine.count += 1;
      else {
        const timer = setInterval(refresh(f), REFRESH_MS);
        timer.unref();
        held.set(key, { count: 1, timer });
      }
      return true;
    },
    running,
    // A turn of this chat runs in another live VS Code window now.
    elsewhere: (key: string): boolean => !free(readLock(file(key))),
    // A closed ticket's lock file goes, unless a turn still holds it.
    drop: (key: string) => (running(key) ? undefined : remove(file(key))),
    // A note with this token, written at `writtenAt` (ms), came from a turn of this chat: one
    // running now, or one that ended after the note was written, a short while ago.
    cameFromTurn(key: string, token: string, writtenAt: number): boolean {
      const lock = readLock(file(key));
      if (!lock || !token) return false;
      const hash = hashOf(token);
      if (lock.tell === hash && running(key)) return true;
      const written = Math.floor(writtenAt);
      return recentEnded(lock).some((e) => e.tell === hash && written <= e.endedAt);
    },
    release(key: string): void {
      const mine = held.get(key);
      if (mine && mine.count > 1) return void (mine.count -= 1);
      if (mine) clearInterval(mine.timer);
      held.delete(key);
      const f = file(key);
      const lock = readLock(f);
      if (lock?.pid !== process.pid || lock.endedAt !== undefined) return;
      // A turn that could tell other chats stays a while as ended, for its notes found late.
      try {
        if (lock.tell) save(f, { ...lock, endedAt: Date.now() });
        else remove(f);
        dropOld(dir);
      } catch {
        // A full or read-only disk: the record ages out as an old lock.
      }
    },
  };
}
