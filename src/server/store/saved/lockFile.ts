import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// A lock older than this was left by a crash, even when its pid now runs something else.
// The same as leader.json's lease.
const STALE_MS = 150_000;
// An ended turn's record stays this long, so a note it left that is found late still counts.
const KEEP_ENDED_MS = 10 * 60_000;

// A turn that ended: the hash of its tell token, and when it ended.
interface Ended {
  tell: string;
  endedAt: number;
}

export interface Lock {
  pid: number;
  at?: number;
  // The sha256 of the turn's tell token (main and epic chats only), never the token.
  tell?: string;
  // Set once the turn ended. An ended record never counts as a running turn.
  endedAt?: number;
  // Earlier turns of this chat that ended a short while ago.
  past?: Ended[];
}

export const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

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

// The ended turns of this chat that are still kept: the one in the record, and older ones.
export function recentEnded(lock: Lock | null): Ended[] {
  const last =
    lock?.tell && lock.endedAt !== undefined ? [{ tell: lock.tell, endedAt: lock.endedAt }] : [];
  return [...(lock?.past ?? []), ...last].filter((e) => Date.now() - e.endedAt < KEEP_ENDED_MS);
}
