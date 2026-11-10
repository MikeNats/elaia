import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { claudeRunner } from '@/server/services/agents/claude/start/startClaude';
import { liveTextOf } from '@/server/services/agents/claude/guardrails/input/readOnlyNote';
import { createStore } from '@/server/store/saved';

// A coder starting or ending must not change Claude's tool list: a changed list makes Claude load
// the whole chat again at full price (the API says "tools_changed"; 2026-10-23).

const base = {
  bin: 'claude',
  sessionId: 'abc',
  permissionMode: 'default',
  allowedTools: [] as string[],
  readOnly: false,
  prompt: 'hi',
};

const flag = (args: string[], name: string) => {
  const at = args.indexOf(name);
  return at === -1 ? null : args[at + 1];
};

function editHook(args: string[]): string {
  const settings = JSON.parse(flag(args, '--settings') ?? '{}') as {
    hooks?: { PreToolUse?: { matcher: string; hooks: { command: string }[] }[] };
  };
  const entry = settings.hooks?.PreToolUse?.find(
    (h) => h.matcher === 'Edit|Write|NotebookEdit|EnterWorktree',
  );
  return entry?.hooks[0]?.command ?? '';
}

function bashHook(args: string[]): string {
  const settings = JSON.parse(flag(args, '--settings') ?? '{}') as {
    hooks?: { PreToolUse?: { matcher: string; hooks: { command: string }[] }[] };
  };
  const entry = settings.hooks?.PreToolUse?.find((h) => h.matcher === 'Bash');
  return entry?.hooks[0]?.command ?? '';
}

// The hook's exit code with one turn's env, and the tool call on stdin. 2 blocks the tool.
function hookExit(command: string, env: Record<string, string>, input = ''): number {
  try {
    execFileSync('sh', ['-c', command], { env: { ...process.env, ...env }, input, stdio: 'pipe' });
    return 0;
  } catch (err) {
    return (err as { status: number }).status;
  }
}

describe('a coder working in the files', () => {
  const free = claudeRunner(base);
  const busy = claudeRunner({ ...base, readOnly: true });

  it('leaves the tool list and the hooks the same', () => {
    for (const name of ['--disallowedTools', '--tools']) {
      expect(flag(busy.args, name), name).toBe(flag(free.args, name));
    }
    // The settings stay the same: Elaia's lock, around the whole claude, keeps the files.
    const { sandbox, ...rest } = JSON.parse(flag(busy.args, '--settings') ?? '{}');
    expect(sandbox).toEqual({ enabled: false });
    expect(flag(busy.args, '--settings')).toBe(flag(free.args, '--settings'));
    const pre = (
      rest as { hooks: { PreToolUse: { matcher: string; hooks: { command: string }[] }[] } }
    ).hooks.PreToolUse;
    expect(pre[0]?.matcher).toBe('Edit|Write|NotebookEdit|EnterWorktree');
    expect(pre[1]?.matcher).toBe('mcp__.*');
    expect(pre[1]?.hooks[0]?.command).toBe(pre[0]?.hooks[0]?.command);
  });

  it('lets one command run 30 minutes: a Build waits for the review in one call', () => {
    expect(free.env?.BASH_MAX_TIMEOUT_MS).toBe('1800000');
  });

  // A changed env starts a new claude. claude.ai connectors join late and change the tool list.
  it('starts with the same env either way, claude.ai connectors off', () => {
    expect(busy.env).toEqual(free.env);
    expect(free.env).toEqual({
      BASH_MAX_TIMEOUT_MS: '1800000',
      ELAIA_LIVE_FILE: '',
      ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
      CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1',
      ELAIA_AGENT: 'claude',
      ELAIA_THREAD: '',
    });
  });

  it('blocks edits while the chat read-only flag is on', () => {
    const live = createStore(mkdtempSync(path.join(tmpdir(), 'elaia-flags-'))).live;
    const ref = { project: '/p', thread: 'T' };
    const turn = claudeRunner({ ...base, liveFile: live.file(ref) });
    const command = editHook(turn.args);
    live.flags(ref, { readOnly: true, noCommit: false });
    expect(hookExit(command, turn.env!)).toBe(2);
    live.flags(ref, { readOnly: false, noCommit: false });
    expect(hookExit(command, turn.env!)).toBe(0);
    expect(hookExit(command, { ELAIA_LIVE_FILE: '' })).toBe(0);
  });

  it('tells Claude not to change files, so it does not try', () => {
    expect(liveTextOf({ readOnly: true })).toMatch(/coder is working/);
    expect(liveTextOf({ readOnly: false })).not.toMatch(/coder is working/);
  });

  it('keeps the turn own live words, before the note', () => {
    expect(liveTextOf({ readOnly: true, liveText: 'Ticket live.' })).toMatch(
      /^Ticket live\.\n\n.*coder is working/s,
    );
  });
});

// No commit is a flag file and a hook on Bash, not deny rules: changed args start a new claude.
describe('No commit', () => {
  const live = createStore(mkdtempSync(path.join(tmpdir(), 'elaia-commit-flag-'))).live;
  const ref = { project: '/p', thread: 'T' };
  const turn = claudeRunner({ ...base, liveFile: live.file(ref) });
  const run = (command: string) =>
    hookExit(
      bashHook(turn.args),
      turn.env!,
      JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
    );
  // Every spelling the old deny rules stopped, and a few more of the same kind.
  const commits = [
    'git commit -m "fix"',
    'git commit',
    'git -C /repo commit -am "x"',
    'git add . && git commit -m "x"',
    'git add .; git commit -m "x"',
    'git add . || git commit',
    'FOO=1 git commit -m x',
    'git -C "/a b" commit -m x',
  ];
  const others = ['git status', 'git log --grep commit', 'echo commit', 'npm test'];

  it('HC5: the hook stops every usual spelling of git commit while the flag is on', () => {
    live.flags(ref, { readOnly: false, noCommit: true });
    for (const command of commits) expect(run(command), command).toBe(2);
    for (const command of others) expect(run(command), command).toBe(0);
  });

  it('HC5: with the flag off it stops nothing', () => {
    live.flags(ref, { readOnly: false, noCommit: false });
    for (const command of commits) expect(run(command), command).toBe(0);
  });
});
