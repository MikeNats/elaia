import { execFileSync } from 'node:child_process';
import type { RepoLook } from './checks/repoChecks';

const git = (cwd: string, args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

const works = (cwd: string, args: string[]): boolean => {
  try {
    git(cwd, args);
    return true;
  } catch {
    return false;
  }
};

// The repo's top folder, spelled as git spells it (on a Mac: /private/var, not /var).
export const repoRoot = (cwd: string): string => git(cwd, ['rev-parse', '--show-toplevel']);

// The .git folder that every worktree of this repo shares.
export const commonDir = (cwd: string): string =>
  git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']);

export const headCommit = (cwd: string): string => git(cwd, ['rev-parse', 'HEAD']);

// The full commit id a name stands for (a branch, HEAD~1, a short id), or null when there is none.
export function resolveCommit(cwd: string, ref: string): string | null {
  // A name that starts with - would be read as a git option.
  if (ref.startsWith('-')) return null;
  try {
    return git(cwd, ['rev-parse', '--verify', `${ref}^{commit}`]);
  } catch {
    return null;
  }
}

export function repoLook(cwd: string): RepoLook {
  return {
    isCommit: (commit) => works(cwd, ['cat-file', '-e', `${commit}^{commit}`]),
    exists: (commit, file) => works(cwd, ['cat-file', '-e', `${commit}:${file}`]),
  };
}
