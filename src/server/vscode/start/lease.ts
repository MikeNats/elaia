import { existsSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const FREE = 'free';
const HOLDER = /^holder-(\d+)$/;

// Is that process still running? EPERM means it runs, as another user.
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

// The folder comes whole, with its one file in it: of two windows only one rename lands.
function makeOnce(dir: string): void {
  if (existsSync(dir)) return;
  const temp = mkdtempSync(`${dir}-`);
  writeFileSync(path.join(temp, FREE), '');
  try {
    renameSync(temp, dir);
  } catch {
    rmSync(temp, { recursive: true, force: true });
  }
}

// Only one VS Code window runs Elaia. The lease is one file whose name says who holds it: `free`
// or `holder-<pid>`. Only a rename moves it, and of two renames of one name only one can land.
export function createLease(root: string) {
  const dir = path.join(root, 'lease');
  const mine = `holder-${process.pid}`;
  return {
    // True when this window holds it now. A holder that is gone frees it; a live one keeps it.
    take(): boolean {
      makeOnce(dir);
      const now = readdirSync(dir).find((name) => name === FREE || HOLDER.test(name));
      if (now === mine) return true;
      const pid = now?.match(HOLDER)?.[1];
      if (!now || (pid && alive(Number(pid)))) return false;
      try {
        renameSync(path.join(dir, now), path.join(dir, mine));
        return true;
      } catch {
        // Another window was first.
        return false;
      }
    },
    release(): void {
      try {
        renameSync(path.join(dir, mine), path.join(dir, FREE));
      } catch {
        // This window does not hold it.
      }
    },
  };
}

export type Lease = ReturnType<typeof createLease>;
