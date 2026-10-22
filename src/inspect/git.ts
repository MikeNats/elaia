import { execFile } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { InspectFile } from '@/shared';
import { addedFile, parseDiff } from './parse';

const run = promisify(execFile);
const git = async (cwd: string, args: string[]): Promise<string> =>
  (await run('git', ['-c', 'core.quotePath=false', ...args], { cwd, maxBuffer: 64 << 20 })).stdout;

// Big new files and too many files would slow the page: these are left out.
const MAX_NEW_BYTES = 256 * 1024;
const MAX_FILES = 40;

export interface LiveCode {
  files: InspectFile[];
  // The file written last: where the coder is.
  latest: string | null;
  head: string;
}

const mtime = (worktree: string, file: string) => {
  try {
    return statSync(path.join(worktree, file)).mtimeMs;
  } catch {
    return 0;
  }
};

function readNew(worktree: string, file: string): InspectFile | null {
  const full = path.join(worktree, file);
  try {
    if (statSync(full).size > MAX_NEW_BYTES) return { path: file, lines: [], cut: true };
    return addedFile(file, readFileSync(full, 'utf8'));
  } catch {
    return null;
  }
}

// Everything the ticket changed since it left the base: commits, edits not committed yet, and
// new files. The newest first.
export async function liveCode(worktree: string, base: string): Promise<LiveCode> {
  const head = (await git(worktree, ['rev-parse', 'HEAD'])).trim();
  const from = (await git(worktree, ['merge-base', base, 'HEAD'])).trim();
  const tracked = parseDiff(
    await git(worktree, ['diff', '--no-color', '--no-ext-diff', '-M', from]),
  );
  const untracked = (await git(worktree, ['ls-files', '-z', '--others', '--exclude-standard']))
    .split('\0')
    .filter(Boolean)
    .flatMap((file) => readNew(worktree, file) ?? []);
  const byTime = [...tracked, ...untracked]
    .map((f) => ({ f, t: mtime(worktree, f.path) }))
    .sort((a, b) => b.t - a.t);
  const latest = byTime.find((x) => x.t > 0)?.f.path ?? null;
  return { files: byTime.slice(0, MAX_FILES).map((x) => x.f), latest, head };
}

// The subjects of the commits from `from` to `to`, oldest first. None when `from` is unknown.
export async function commitsBetween(worktree: string, from: string, to: string) {
  if (!from || from === to) return [];
  const out = await git(worktree, ['log', '--reverse', '--format=%s', `${from}..${to}`]).catch(
    () => '',
  );
  return out.split('\n').filter(Boolean);
}
