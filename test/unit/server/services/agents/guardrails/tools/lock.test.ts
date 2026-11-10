import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  bwrapArgs,
  canLock,
  lockedCommand,
  lockProfile,
  realPath,
  type LockRules,
} from '@/server/services/agents/guardrails/tools/lock';

let dir: string;
beforeEach(() => {
  dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'elaia-lock-')));
});

// One shell command inside the lock. Its exit code: 0 = it went through.
function inLock(rules: LockRules, command: string): number {
  const start = lockedCommand(rules, '/bin/sh', ['-c', command]);
  return spawnSync(start.command, start.args, { stdio: 'pipe' }).status ?? -1;
}

describe.runIf(canLock())('the lock (macOS sandbox, or bubblewrap on Linux)', () => {
  it('blocks every way to change a locked file: write, move, copy over, link, mode', () => {
    const file = path.join(dir, 'settings.json');
    writeFileSync(file, '{}');
    const rules = { deny: [file], allow: [] };
    expect(inLock(rules, `echo x > '${file}'`)).not.toBe(0);
    expect(inLock(rules, `mv '${file}' '${dir}/old.json'`)).not.toBe(0);
    expect(inLock(rules, `echo x > '${dir}/new' && mv '${dir}/new' '${file}'`)).not.toBe(0);
    expect(inLock(rules, `rm '${file}'`)).not.toBe(0);
    expect(inLock(rules, `chmod 777 '${file}'`)).not.toBe(0);
    expect(readFileSync(file, 'utf8')).toBe('{}');
  });

  it('blocks renaming any folder above it, but not new files next to it', () => {
    const file = path.join(dir, 'docs', 'rules', 'code.md');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, '- be kind');
    const rules = { deny: [file], allow: [] };
    expect(inLock(rules, `mv '${dir}/docs' '${dir}/docs2'`)).not.toBe(0);
    expect(inLock(rules, `mv '${dir}/docs/rules' '${dir}/docs/r2'`)).not.toBe(0);
    expect(inLock(rules, `echo ok > '${dir}/docs/rules/other.md'`)).toBe(0);
    expect(inLock(rules, `mkdir '${dir}/docs/more'`)).toBe(0);
  });

  it('locks a whole folder, but an allowed folder inside it stays open', () => {
    const store = path.join(dir, 'store');
    mkdirSync(path.join(store, 'asks'), { recursive: true });
    const rules = { deny: [store], allow: [path.join(store, 'asks')] };
    expect(inLock(rules, `echo x > '${store}/approvals.json'`)).not.toBe(0);
    expect(inLock(rules, `echo x > '${store}/asks/asks.json'`)).toBe(0);
  });

  it('locks the file a symlink points to (and the link, on macOS)', () => {
    const real = path.join(dir, 'plugin.js');
    const link = path.join(dir, 'bin-plugin');
    writeFileSync(real, 'code');
    symlinkSync(real, link);
    const rules = { deny: [link], allow: [] };
    expect(inLock(rules, `echo x > '${real}'`)).not.toBe(0);
    // macOS locks the link too. Linux cannot mount on a link: there it can be swapped.
    if (process.platform === 'darwin') expect(inLock(rules, `rm '${link}'`)).not.toBe(0);
  });

  it('ps still runs; a folder not made yet can still be made', () => {
    const rules = { deny: [path.join(dir, 'docs', 'rules', 'code.md')], allow: [] };
    expect(inLock(rules, '/bin/ps -p $$ -o pid=')).toBe(0);
    expect(inLock(rules, `mkdir -p '${dir}/docs/other'`)).toBe(0);
    expect(inLock(rules, `echo x > '${dir}/docs/rules/code.md'`)).not.toBe(0);
  });

  it.runIf(process.platform === 'darwin')(
    'cannot start a sandbox inside it (so Claude and Copilot run theirs off)',
    () => {
      const rules = { deny: [path.join(dir, 'kept')], allow: [] };
      expect(
        inLock(rules, `/usr/bin/sandbox-exec -p '(version 1)(allow default)' /usr/bin/true`),
      ).not.toBe(0);
    },
  );
});

describe('the Linux lock (bubblewrap) rules', () => {
  it('mounts each folder above a locked path on itself, then the path read-only, then allowed ones', () => {
    const file = path.join(dir, 'docs', 'rules', 'code.md');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, '- be kind');
    mkdirSync(path.join(dir, 'store', 'asks'), { recursive: true });
    const args = bwrapArgs({
      deny: [file, path.join(dir, 'missing.json'), path.join(dir, 'store')],
      allow: [path.join(dir, 'store', 'asks')],
    });
    const at = (...words: string[]) => args.join(' ').indexOf(words.join(' '));
    expect(args.slice(0, 3)).toEqual(['--dev-bind', '/', '/']);
    expect(at('--bind', path.join(dir, 'docs'))).toBeGreaterThan(0);
    expect(at('--ro-bind', file, file)).toBeGreaterThan(
      at('--bind', path.join(dir, 'docs', 'rules')),
    );
    expect(at('--bind', path.join(dir, 'store', 'asks'))).toBeGreaterThan(
      at('--ro-bind', path.join(dir, 'store')),
    );
    // Linux can lock only what exists, and a folder inside a locked one is not made writable.
    expect(args).not.toContain(path.join(dir, 'missing.json'));
    expect(at('--bind', path.join(dir, 'store'), path.join(dir, 'store'))).toBe(-1);
  });

  it('a symlink is locked by what it points to: a link cannot be mounted on', () => {
    mkdirSync(path.join(dir, 'bin'));
    writeFileSync(path.join(dir, 'plugin.js'), 'code');
    symlinkSync(path.join(dir, 'plugin.js'), path.join(dir, 'bin', 'tool'));
    const args = bwrapArgs({ deny: [path.join(dir, 'bin', 'tool')], allow: [] });
    const target = path.join(dir, 'plugin.js');
    expect(args.join(' ')).toContain(`--ro-bind ${target} ${target}`);
    expect(args.join(' ')).not.toContain(`--ro-bind ${path.join(dir, 'bin')} `);
  });
});

describe('the lock rules', () => {
  it('a path through /tmp is matched by its real path', () => {
    const link = path.join(tmpdir(), 'not-made-yet', 'x.json');
    expect(realPath(link)).toBe(path.join(realpathSync(tmpdir()), 'not-made-yet', 'x.json'));
  });

  it('quotes paths, and keeps allowed folders after the denied ones', () => {
    const profile = lockProfile({ deny: ['/a/b"c'], allow: ['/a/ok'] });
    expect(profile).toContain('(subpath "/a/b\\"c")');
    expect(profile.indexOf('(allow file-write*')).toBeGreaterThan(
      profile.indexOf('(deny file-write*'),
    );
  });

  it('a command that is not there starts as it is, so it fails as "not found"', () => {
    const start = lockedCommand({ deny: [], allow: [] }, 'no-such-agent-xyz', ['-p']);
    expect(start).toEqual({ command: 'no-such-agent-xyz', args: ['-p'] });
  });
});
