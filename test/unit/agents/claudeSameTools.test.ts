import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { claudeAdapter } from '@/agents';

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
  const free = claudeAdapter(base);
  const busy = claudeAdapter({ ...base, readOnly: true });

  it('leaves the tool list the same', () => {
    for (const name of ['--disallowedTools', '--tools', '--settings']) {
      expect(flag(busy.args, name), name).toBe(flag(free.args, name));
    }
  });

  it('blocks edits with a hook that reads this turn only', () => {
    expect(busy.env).toEqual({ ELAIA_READ_ONLY: '1' });
    expect(free.env).toEqual({ ELAIA_READ_ONLY: '0' });
    const command = editHook(busy.args);
    expect(hookExit(command, busy.env!)).toBe(2);
    expect(hookExit(command, free.env!)).toBe(0);
  });

  it('tells Claude not to change files, so it does not try', () => {
    expect(flag(busy.args, '--append-system-prompt')).toMatch(/coder is working/);
    expect(flag(free.args, '--append-system-prompt') ?? '').not.toMatch(/coder is working/);
  });

  it('keeps the turn own words, after the note', () => {
    const turn = claudeAdapter({ ...base, readOnly: true, extraSystemPrompt: 'Ticket rules.' });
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
