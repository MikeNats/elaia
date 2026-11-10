import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { claudeArgs, claudeRunner } from '@/server/services/agents/claude/start/startClaude';
import { liveTextOf } from '@/server/services/agents/claude/guardrails/input/readOnlyNote';

// Live lines change every turn, so they go in with each message. The system prompt must stay
// the same, so the chat stays cached.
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
const liveHook = (args: string[]) => {
  const s = JSON.parse(flag(args, '--settings') ?? '{}') as {
    hooks?: { UserPromptSubmit?: { hooks: { command: string }[] }[] };
  };
  return s.hooks?.UserPromptSubmit?.[0]?.hooks[0]?.command ?? '';
};
const runHook = (command: string, file: string) =>
  execFileSync('sh', ['-c', command], {
    env: { ...process.env, ELAIA_LIVE_FILE: file },
    encoding: 'utf8',
  });

describe('live lines', () => {
  it('the hook prints the chat live file', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'live-')), 'chat.txt');
    writeFileSync(file, 'Elaia, live: building');
    expect(runHook(liveHook(claudeArgs(base)), file)).toBe('Elaia, live: building');
  });
  it('no file: the hook prints nothing and the turn goes on (H3)', () => {
    expect(runHook(liveHook(claudeArgs(base)), '/nowhere/chat.txt')).toBe('');
    expect(runHook(liveHook(claudeArgs(base)), '')).toBe('');
  });
  it('the same --settings on turns with other live lines (H8)', () => {
    const a = claudeArgs({ ...base, liveText: 'one' });
    const b = claudeArgs({ ...base, liveText: 'two', readOnly: true });
    expect(flag(a, '--settings')).toBe(flag(b, '--settings'));
  });
  it('new rules reach old chats', () => {
    expect(flag(claudeArgs(base), '--system-prompt-snapshot')).toBe('off');
  });
  it('the read-only note is a live line, not system prompt (H7: the block hook is untouched)', () => {
    const args = claudeArgs({ ...base, readOnly: true, extraSystemPrompt: 'rules' });
    expect(flag(args, '--append-system-prompt')).toBe('rules');
    expect(liveTextOf({ readOnly: true, liveText: 'Elaia, live: x' })).toMatch(
      /x[\s\S]*coder is working/,
    );
    expect(liveTextOf({ readOnly: false })).toBe('');
    const hooks = JSON.parse(flag(args, '--settings') ?? '{}').hooks.PreToolUse as {
      matcher: string;
      hooks: { command: string }[];
    }[];
    const block = hooks.find((h) => h.matcher === 'Edit|Write|NotebookEdit|EnterWorktree');
    expect(block?.hooks[0]?.command).toContain('.read-only');
  });
  it('a skill command stays the first word of what Claude gets (H1)', () => {
    const r = claudeRunner({
      ...base,
      prompt: '/push 12',
      liveText: 'Elaia, live: ready',
      liveFile: '/x/chat.txt',
    });
    expect(JSON.parse(r.input).message.content).toEqual([{ type: 'text', text: '/push 12' }]);
    expect(r.env?.ELAIA_LIVE_FILE).toBe('/x/chat.txt');
  });
});
