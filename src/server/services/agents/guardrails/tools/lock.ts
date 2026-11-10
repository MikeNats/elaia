import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { runnable } from '@/server/services/agents/start/findAgents';

// What an agent's lock keeps: paths no agent may write, and folders inside them it still may.
export interface LockRules {
  deny: string[];
  allow: string[];
}

// macOS's own sandbox. Claude Code and Codex use it for their sandboxes too.
export const LOCK_TOOL = '/usr/bin/sandbox-exec';
// Linux (and Windows through WSL2): bubblewrap, as Claude Code's own sandbox there.
export const LINUX_LOCK_TOOL = 'bwrap';

let bwrapAnswer: boolean | undefined;
// bwrap is there and may make its sandbox (Ubuntu 24.04 can forbid that).
function bwrapWorks(): boolean {
  bwrapAnswer ??=
    spawnSync(LINUX_LOCK_TOOL, ['--dev-bind', '/', '/', '--', 'true'], { stdio: 'ignore' })
      .status === 0;
  return bwrapAnswer;
}

export const canLock = (): boolean =>
  process.platform === 'darwin'
    ? existsSync(LOCK_TOOL)
    : process.platform === 'linux' && bwrapWorks();

// The sandbox matches real paths (/private/tmp, not /tmp). A path not made yet: its nearest
// folder that exists, made real, plus the rest.
export function realPath(p: string): string {
  const rest: string[] = [];
  let at = path.resolve(p);
  for (;;) {
    try {
      return path.join(realpathSync(at), ...rest.reverse());
    } catch {
      const up = path.dirname(at);
      if (up === at) return path.resolve(p);
      rest.push(path.basename(at));
      at = up;
    }
  }
}

// A symlink is locked twice: the link itself (no swapping it) and what it points to.
const bothPaths = (p: string) => [
  path.join(realPath(path.dirname(p)), path.basename(p)),
  realPath(p),
];

// Every folder above a path, up to (not with) the root.
function above(p: string): string[] {
  const out: string[] = [];
  for (let at = path.dirname(p); at !== path.dirname(at); at = path.dirname(at)) out.push(at);
  return out;
}

// No set-user-id program (ps) can start inside a sandbox. ps only reads, so it runs outside.
const PS_OUTSIDE = '(allow process-exec (with no-sandbox) (literal "/bin/ps"))';

const quoted = (p: string) => `"${p.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const rule = (verb: string, kind: string, paths: string[]) =>
  paths.length === 0
    ? ''
    : `(${verb} file-write* ${paths.map((p) => `(${kind} ${quoted(p)})`).join(' ')})`;

// Allow all, but never write a denied path. The last rule that matches wins, so allowed folders
// come after. Each folder above a denied path is locked too: no "rename it, edit, rename back".
export function lockProfile(rules: LockRules): string {
  const deny = [...new Set(rules.deny.flatMap(bothPaths))].sort();
  const allow = [...new Set(rules.allow.map(realPath))].sort();
  // Only folders that exist: one not made yet can still be made (a new docs/, say).
  const folders = [...new Set(deny.flatMap(above))]
    .filter((f) => !deny.includes(f) && existsSync(f))
    .sort();
  return [
    '(version 1)',
    '(allow default)',
    PS_OUTSIDE,
    rule('deny', 'subpath', deny),
    rule('allow', 'subpath', allow),
    rule('deny', 'literal', folders),
  ].join('');
}

const inside = (p: string, folder: string) => p === folder || p.startsWith(`${folder}${path.sep}`);
const byDepth = (a: string, b: string) => a.split(path.sep).length - b.split(path.sep).length;
const made = (p: string): string | null => (existsSync(p) ? realpathSync(p) : null);

// Linux can lock only what exists. A symlink cannot be mounted on: what it points to is locked
// (its folder would be too much: ~/.claude/settings.json is often a link).
const lockable = made;

// Linux: the whole system as it is, then each denied path read-only on top, then allowed folders
// writable again. A mount point cannot be renamed, so each folder above a denied path is mounted
// on itself: no "rename it, edit, rename back".
export function bwrapArgs(rules: LockRules): string[] {
  const deny = [...new Set(rules.deny.map(lockable))].filter((p) => p !== null).sort(byDepth);
  const allow = [...new Set(rules.allow.map(made))].filter((p) => p !== null).sort(byDepth);
  const folders = [...new Set(deny.flatMap(above))]
    .filter((f) => !deny.some((d) => inside(f, d)))
    .sort(byDepth);
  return [
    ['--dev-bind', '/', '/'],
    ...folders.map((f) => ['--bind', f, f]),
    ...deny.map((p) => ['--ro-bind', p, p]),
    ...allow.map((a) => ['--bind', a, a]),
    ['--die-with-parent'],
  ].flat();
}

// The command to start an agent with, inside its lock. One that is not there starts as it is,
// so its start fails the usual way ("not found"), not inside the sandbox tool.
export function lockedCommand(rules: LockRules, command: string, args: string[]) {
  if (!runnable(command)) return { command, args };
  if (process.platform === 'linux')
    return { command: LINUX_LOCK_TOOL, args: [...bwrapArgs(rules), '--', command, ...args] };
  return { command: LOCK_TOOL, args: ['-p', lockProfile(rules), command, ...args] };
}
