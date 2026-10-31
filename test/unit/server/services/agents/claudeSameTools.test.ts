import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { claudeRunner } from '@/server/services/agents';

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
  const entry = settings.hooks?.PreToolUse?.find((h) => h.matcher === 'Edit|Write|NotebookEdit');
  return entry?.hooks[0]?.command ?? '';
}

// The hook's exit code with ELAIA_READ_ONLY set as one turn sets it. 2 blocks the tool.
function hookExit(command: string, env: Record<string, string>): number {
  try {
    execFileSync('sh', ['-c', command], { env: { ...process.env, ...env }, stdio: 'pipe' });
    return 0;
  } catch (err) {
    return (err as { status: number }).status;
  }
}

describe('a coder working in the files', () => {
  const free = claudeRunner(base);
  const busy = claudeRunner({ ...base, readOnly: true });

  it('leaves the tool list the same', () => {
    for (const name of ['--disallowedTools', '--tools', '--settings']) {
      expect(flag(busy.args, name), name).toBe(flag(free.args, name));
    }
  });

  it('lets one command run 30 minutes: a Build waits for the review in one call', () => {
    expect(free.env?.BASH_MAX_TIMEOUT_MS).toBe('1800000');
  });

  it('blocks edits with a hook that reads this turn only', () => {
    expect(busy.env).toEqual({
      ELAIA_READ_ONLY: '1',
      BASH_MAX_TIMEOUT_MS: '1800000',
      ELAIA_PAUSE_FILE: '',
    });
    expect(free.env).toEqual({
      ELAIA_READ_ONLY: '0',
      BASH_MAX_TIMEOUT_MS: '1800000',
      ELAIA_PAUSE_FILE: '',
    });
    const command = editHook(busy.args);
    expect(hookExit(command, busy.env!)).toBe(2);
    expect(hookExit(command, free.env!)).toBe(0);
  });

  it('tells Claude not to change files, so it does not try', () => {
    expect(flag(busy.args, '--append-system-prompt')).toMatch(/coder is working/);
    expect(flag(free.args, '--append-system-prompt') ?? '').not.toMatch(/coder is working/);
  });

  it('keeps the turn own words, after the note', () => {
    const turn = claudeRunner({ ...base, readOnly: true, extraSystemPrompt: 'Ticket rules.' });
    expect(flag(turn.args, '--append-system-prompt')).toMatch(
      /^Ticket rules\.\n\n.*coder is working/s,
    );
  });

  it('offers no Allow card for an edit the hook blocked', () => {
    const [done] = busy.parseLine(
      JSON.stringify({
        type: 'result',
        subtype: 'success',
        permission_denials: [{ tool_name: 'Write', tool_input: { file_path: '/repo/a.txt' } }],
      }),
    );
    expect(done).toMatchObject({ kind: 'done', denied: [] });
  });

  it('still offers one for an edit refused when no coder works', () => {
    const [done] = free.parseLine(
      JSON.stringify({
        type: 'result',
        subtype: 'success',
        permission_denials: [{ tool_name: 'Write', tool_input: { file_path: '/repo/a.txt' } }],
      }),
    );
    expect(done).toMatchObject({ kind: 'done', denied: [{ tool: 'Write' }] });
  });
});

interface Hooks {
  hooks?: { PreToolUse?: { matcher: string; hooks: { command: string; timeout?: number }[] }[] };
}
const pauseEntry = (args: string[]) =>
  (JSON.parse(flag(args, '--settings') ?? '{}') as Hooks).hooks?.PreToolUse?.find(
    (h) => h.matcher === '*',
  )?.hooks[0];

describe("Inspect's Pause", () => {
  // VS Code keeps Elaia's files under "Application Support": a folder name with a space.
  const dir = mkdtempSync(path.join(tmpdir(), 'elaia pause '));
  const file = path.join(dir, 'chat.pause');
  const build = claudeRunner({ ...base, pauseFile: file });
  const plain = claudeRunner(base);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it(
    'a Build turn waits at its next tool call while the pause file is there',
    { timeout: 10_000 },
    async () => {
      writeFileSync(file, '');
      const hook = spawn('sh', ['-c', pauseEntry(build.args)?.command ?? 'exit 9'], {
        env: { ...process.env, ...build.env },
      });
      const ended = new Promise<number | null>((resolve) => hook.on('close', resolve));
      try {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        expect(hook.exitCode).toBeNull();
        rmSync(file);
        expect(await ended).toBe(0);
      } finally {
        // A failed check must not leave the hook waiting forever.
        hook.kill();
      }
    },
  );

  it('any other turn names no pause file, so the hook lets the call go at once', () => {
    expect(plain.env?.ELAIA_PAUSE_FILE).toBe('');
    expect(hookExit(pauseEntry(plain.args)?.command ?? 'exit 9', plain.env!)).toBe(0);
  });

  it('keeps --settings the same: the file is in the env, so Claude loads nothing again', () => {
    expect(flag(build.args, '--settings')).toBe(flag(plain.args, '--settings'));
    expect(build.env?.ELAIA_PAUSE_FILE).toBe(file);
  });

  it("gives a pause a day, not Claude's 60 seconds", () => {
    expect(pauseEntry(plain.args)?.timeout).toBe(86_400);
  });
});
