import { readFileSync } from 'node:fs';

// A lock older than this was left by a crash, even when its pid now runs something else.
// The same as leader.json's lease.
const STALE_MS = 150_000;
// An ended turn's record stays this long, so the next window knows who ran the chat last.
const KEEP_ENDED_MS = 10 * 60_000;

export interface Lock {
  pid: number;
  at?: number;
  // Set once the turn ended. An ended record never counts as a running turn.
  endedAt?: number;
}

export function readLock(file: string): Lock | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Lock;
  } catch {
    return null;
  }
}

// Is that process still running? EPERM means it runs, as another user.
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

// Free when nobody holds it, its turn ended, this window holds it, or its holder is gone: a
// dead pid or an old time. A lock with no time was written by an older Elaia, so it is old.
export function free(lock: Lock | null): boolean {
  if (!lock || lock.endedAt !== undefined || lock.pid === process.pid) return true;
  const old = typeof lock.at !== 'number' || Date.now() - lock.at > STALE_MS;
  return old || !alive(lock.pid);
}

// An ended record past its time: it can go.
export const forgotten = (lock: Lock): boolean =>
  lock.endedAt !== undefined && Date.now() - lock.endedAt >= KEEP_ENDED_MS;
