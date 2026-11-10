import { mkdtempSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { addCoAuthorHook } from '@/server/vscode/git/coAuthorHook';
import { git, makeRepo } from '../../../../support/gitRepo';

// Only temp repos, and no global or system git config: a core.hooksPath set there would send
// the hook outside the temp folder.
beforeAll(() => {
  const empty = path.join(mkdtempSync(path.join(tmpdir(), 'elaia-hook-cfg-')), 'gitconfig');
  writeFileSync(empty, '');
  process.env.GIT_CONFIG_GLOBAL = empty;
  process.env.GIT_CONFIG_NOSYSTEM = '1';
});

const MESSAGE = [
  'Fix the export',
  '',
  'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>',
  'co-authored-by: GPT-5 <bot@openai.com>',
  'CO-AUTHORED-BY: Copilot <copilot@github.com>',
  'Co-Authored-By: Ann Lee <ann@example.com>',
].join('\n');

const commit = (dir: string, message: string) => {
  writeFileSync(path.join(dir, 'new.md'), `${Math.random()}\n`);
  git(dir, 'add', 'new.md');
  git(dir, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', message);
  return git(dir, 'log', '-1', '--format=%B');
};
const hookOf = (repo: string) => path.join(repo, '.git', 'hooks', 'commit-msg');

describe("Elaia's commit-msg hook", () => {
  it('goes into the repo, can run, and starts with its mark', async () => {
    const repo = makeRepo();
    expect(await addCoAuthorHook(repo)).toEqual({ kind: 'ours' });
    const text = readFileSync(hookOf(repo), 'utf8');
    expect(text.split('\n').slice(0, 2)).toEqual(['#!/bin/sh', '# elaia: no AI co-author lines']);
    expect(statSync(hookOf(repo)).mode & 0o777).toBe(0o755);
  });

  it('removes the AI co-author lines and keeps a person', async () => {
    const repo = makeRepo();
    await addCoAuthorHook(repo);
    expect(commit(repo, MESSAGE)).toBe(
      'Fix the export\n\nCo-Authored-By: Ann Lee <ann@example.com>',
    );
  });

  it('works for a commit in a worktree too', async () => {
    const repo = makeRepo();
    await addCoAuthorHook(repo);
    const worktree = path.join(mkdtempSync(path.join(tmpdir(), 'elaia-hook-wt-')), 'wt');
    git(repo, 'worktree', 'add', '-q', worktree, '-b', 'ticket');
    expect(commit(worktree, MESSAGE)).toBe(
      'Fix the export\n\nCo-Authored-By: Ann Lee <ann@example.com>',
    );
  });

  it('leaves a message with no co-author line as it is', async () => {
    const repo = makeRepo();
    await addCoAuthorHook(repo);
    expect(commit(repo, 'Plain message\n\nMore words.')).toBe('Plain message\n\nMore words.');
  });

  it('follows core.hooksPath', async () => {
    const repo = makeRepo();
    git(repo, 'config', 'core.hooksPath', '.githooks');
    expect(await addCoAuthorHook(repo)).toEqual({ kind: 'ours' });
    expect(readFileSync(path.join(repo, '.githooks', 'commit-msg'), 'utf8')).toContain(
      '# elaia: no AI co-author lines',
    );
    expect(commit(repo, MESSAGE)).toBe(
      'Fix the export\n\nCo-Authored-By: Ann Lee <ann@example.com>',
    );
  });

  it("leaves another tool's hook alone and says where it is", async () => {
    const repo = makeRepo();
    const theirs = '#!/bin/sh\necho theirs\n';
    mkdirSync(path.dirname(hookOf(repo)), { recursive: true });
    writeFileSync(hookOf(repo), theirs);
    expect(await addCoAuthorHook(repo)).toEqual({ kind: 'foreign', file: hookOf(repo) });
    expect(readFileSync(hookOf(repo), 'utf8')).toBe(theirs);
  });

  it('writes over its own hook again', async () => {
    const repo = makeRepo();
    await addCoAuthorHook(repo);
    writeFileSync(hookOf(repo), '#!/bin/sh\n# elaia: no AI co-author lines\nexit 0\n');
    expect(await addCoAuthorHook(repo)).toEqual({ kind: 'ours' });
    expect(readFileSync(hookOf(repo), 'utf8')).toContain('grep -viE');
  });

  it('a folder that is no git repo: nothing', async () => {
    const plain = mkdtempSync(path.join(tmpdir(), 'elaia-hook-plain-'));
    expect(await addCoAuthorHook(plain)).toEqual({ kind: 'none' });
  });
});
