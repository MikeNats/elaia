import path from 'node:path';
import { execFile } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import type { HookResult } from '@/server/store/inMemory';

const run = promisify(execFile);
const MARK = '# elaia: no AI co-author lines';

// Plain POSIX sh: sed -i differs on macOS, so filter to a temp file, then move it back. grep
// exits 1 when it removed every line; the hook still succeeds.
const SCRIPT = [
  '#!/bin/sh',
  MARK,
  '# Deletes Co-Authored-By lines that name an AI from the commit message.',
  'msg="$1"',
  'tmp="$msg.elaia"',
  `grep -viE '^co-authored-by:.*(claude|anthropic|openai|gpt|codex|gemini|copilot|cursor|aider)' "$msg" > "$tmp"`,
  'mv "$tmp" "$msg"',
  'exit 0',
  '',
].join('\n');

// The repo's real hooks folder: git follows core.hooksPath, and worktrees share it.
async function hooksFolder(project: string): Promise<string | null> {
  try {
    const { stdout } = await run('git', ['rev-parse', '--git-path', 'hooks'], { cwd: project });
    return path.resolve(project, stdout.trim());
  } catch {
    return null;
  }
}

// Writes Elaia's commit-msg hook where there is none, or only ours. Another hook stays as it is.
export async function addCoAuthorHook(project: string): Promise<HookResult> {
  const folder = await hooksFolder(project);
  if (!folder) return { kind: 'none' };
  const file = path.join(folder, 'commit-msg');
  if (existsSync(file) && !readFileSync(file, 'utf8').split('\n').includes(MARK))
    return { kind: 'foreign', file };
  mkdirSync(folder, { recursive: true });
  writeFileSync(file, SCRIPT);
  chmodSync(file, 0o755);
  return { kind: 'ours' };
}
