import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { claudeRunner } from '@/server/services/agents/claude/startClaude';
import type { AgentEvent } from '@/server/services/agents/chatAgent';

function fixture(name: string): string[] {
  const url = new URL(`../../../../../fixtures/claude/${name}.jsonl`, import.meta.url);
  return readFileSync(url, 'utf8').trim().split('\n');
}

const base = {
  bin: 'claude',
  sessionId: null,
  permissionMode: 'acceptEdits',
  allowedTools: [] as string[],
  readOnly: false,
  prompt: 'hi',
};

function run(name: string): AgentEvent[] {
  const adapter = claudeRunner(base);
  return [...fixture(name).flatMap((l) => adapter.parseLine(l)), ...adapter.finish(0, '')];
}

describe('claude adapter', () => {
  it('a read-only turn runs shell commands in a sandbox that writes nothing in its folder', () => {
    const settings = (turn: object) => {
      const args = claudeRunner({ ...base, ...turn }).args;
      return JSON.parse(args[args.indexOf('--settings') + 1]!) as Record<string, unknown>;
    };
    const dirs = ['/repo/.worktrees/t1', '/repo'];
    expect(settings({ readOnly: true, readOnlyDirs: dirs }).sandbox).toEqual({
      enabled: true,
      failIfUnavailable: true,
      allowUnsandboxedCommands: false,
      filesystem: { denyWrite: dirs },
    });
    expect(settings({}).sandbox).toBeUndefined();
  });

  it('turns a recorded turn into session, init, tool, result, text and done events', () => {
    const events = run('turn').filter((e) => e.kind !== 'tokens');
    expect(events.map((e) => e.kind)).toEqual([
      'session',
      'init',
      'tool',
      'tool-result',
      'text',
      'done',
    ]);
    expect(events[2]).toMatchObject({ kind: 'tool', name: 'Read' });
    expect(events[4]).toMatchObject({ kind: 'text', text: 'It says hello from file "a".' });
  });

  it('counts cached tokens and every model of the session, helper agents too', () => {
    const [done] = claudeRunner(base).parseLine(
      JSON.stringify({
        type: 'result',
        subtype: 'success',
        session_id: 'one',
        total_cost_usd: 1.5,
        // This turn's main agent only: not what counts.
        usage: { input_tokens: 999 },
        modelUsage: {
          'claude-opus-5-5': {
            inputTokens: 4,
            outputTokens: 124,
            cacheReadInputTokens: 27951,
            cacheCreationInputTokens: 28168,
          },
          'claude-haiku-5-5': {
            inputTokens: 1,
            outputTokens: 2,
            cacheReadInputTokens: 3,
            cacheCreationInputTokens: 4,
          },
        },
      }),
    );
    expect(done).toMatchObject({
      kind: 'done',
      isError: false,
      sessionId: 'one',
      tokens: { in: 5, out: 126, cacheRead: 27954, cacheWrite: 28172, costUsd: 1.5 },
    });
  });

  it('a refused tool brings no card: the words are the agent own', () => {
    const events = run('deny');
    expect(events.at(-1)).toMatchObject({ kind: 'done', isError: false });
    expect(events.at(-2)).toMatchObject({ kind: 'text' });
  });

  it('a refused pop-up question is not lost: it comes as words, with its options', () => {
    const [text] = claudeRunner(base).parseLine(
      JSON.stringify({
        type: 'result',
        subtype: 'success',
        permission_denials: [
          {
            tool_name: 'AskUserQuestion',
            tool_input: {
              questions: [{ question: 'Which one?', options: [{ label: 'A' }, { label: 'B' }] }],
            },
          },
        ],
      }),
    );
    expect(text).toEqual({ kind: 'text', text: 'Which one?\n\n- A\n- B' });
  });

  it('ignores lines that are not JSON', () => {
    expect(claudeRunner(base).parseLine('Warning: something')).toEqual([]);
  });

  it('says the run failed when no result line ever came', () => {
    const events = claudeRunner(base).finish(1, 'boom');
    expect(events).toEqual([
      expect.objectContaining({
        kind: 'done',
        isError: true,
        error: expect.stringContaining('boom'),
      }),
    ]);
  });

  it('resumes, limits tools and sends the prompt on stdin', () => {
    const adapter = claudeRunner({
      ...base,
      sessionId: 'abc',
      allowedTools: ['Bash(mytool:*)'],
      readOnly: true,
    });
    expect(adapter.args).toEqual(
      expect.arrayContaining(['-p', '--resume', 'abc', '--output-format', 'stream-json']),
    );
    expect(adapter.args.join(' ')).toContain('--allowedTools Bash(mytool:*)');
    // Read-only blocks edits with a hook, so the tool list stays the same (claudeSameTools.test).
    expect(adapter.args.join(' ')).toContain('--disallowedTools AskUserQuestion');
    expect(adapter.env).toEqual({
      BASH_MAX_TIMEOUT_MS: '1800000',
      ELAIA_LIVE_FILE: '',
      ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
      ELAIA_AGENT: 'claude',
      ELAIA_THREAD: '',
    });
    expect(adapter.args).not.toContain('hi');
    expect(JSON.parse(adapter.input).message.content).toEqual([{ type: 'text', text: 'hi' }]);
  });

  it('sends photos as one stream-json user message: the words, then one image block each', () => {
    const images = [
      { mediaType: 'image/png', data: 'AAA' },
      { mediaType: 'image/jpeg', data: 'BBB' },
    ];
    const adapter = claudeRunner({ ...base, images });
    expect(adapter.args.join(' ')).toContain('--input-format stream-json');
    expect(adapter.input.endsWith('\n')).toBe(true);
    expect(adapter.input.trim().split('\n')).toHaveLength(1);
    expect(JSON.parse(adapter.input)).toEqual({
      type: 'user',
      message: {
        role: 'user',
        content: [
          { type: 'text', text: 'hi' },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAA' } },
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'BBB' } },
        ],
      },
      parent_tool_use_id: null,
      session_id: '',
    });
  });

  // One shape for every message, so a claude that stays open can take the next one.
  it('without photos sends the same one-line user message, with the words only', () => {
    const adapter = claudeRunner({ ...base, images: [] });
    expect(adapter.args.join(' ')).toContain('--input-format stream-json');
    expect(adapter.input.trim().split('\n')).toHaveLength(1);
    expect(JSON.parse(adapter.input).message.content).toEqual([{ type: 'text', text: 'hi' }]);
  });

  it('sends the effort you picked, and none for the default', () => {
    expect(claudeRunner({ ...base, effort: 'xhigh' }).args.join(' ')).toContain('--effort xhigh');
    expect(claudeRunner({ ...base, effort: 'default' }).args).not.toContain('--effort');
    expect(claudeRunner(base).args).not.toContain('--effort');
  });

  it('always turns off the co-author line, as one --settings argument', () => {
    for (const turn of [base, { ...base, sessionId: 'abc', readOnly: true }]) {
      const args = claudeRunner(turn).args;
      const at = args.indexOf('--settings');
      expect(at).toBeGreaterThan(-1);
      expect(JSON.parse(args[at + 1]!)).toMatchObject({ includeCoAuthoredBy: false });
    }
  });
});

describe('the init line', () => {
  const line = (o: object) => claudeRunner(base).parseLine(JSON.stringify(o));

  it('gives the real model and the slash commands', () => {
    const events = line({
      type: 'system',
      subtype: 'init',
      session_id: 's1',
      model: 'claude-opus-5-5',
      slash_commands: ['review', 'compact', 7],
    });
    expect(events).toEqual([
      { kind: 'session', sessionId: 's1' },
      { kind: 'init', model: 'claude-opus-5-5', slashCommands: ['review', 'compact'] },
    ]);
  });

  it('still gives the session when the model and commands are missing or odd', () => {
    const events = line({ type: 'system', subtype: 'init', session_id: 's1', slash_commands: 'x' });
    expect(events).toEqual([
      { kind: 'session', sessionId: 's1' },
      { kind: 'init', model: null, slashCommands: [] },
    ]);
  });
});

describe('claude lines from subagents and errors', () => {
  const line = (o: object) => claudeRunner(base).parseLine(JSON.stringify(o));

  it('ignores text from a subagent and from user lines', () => {
    const sub = {
      type: 'assistant',
      parent_tool_use_id: 'toolu_1',
      message: { content: [{ type: 'text', text: 'subagent chatter' }] },
    };
    const prompt = {
      type: 'user',
      parent_tool_use_id: 'toolu_1',
      message: { content: [{ type: 'text', text: 'the Task prompt' }] },
    };
    const top = {
      type: 'assistant',
      parent_tool_use_id: null,
      message: { content: [{ type: 'text', text: 'mine' }] },
    };
    expect(line(sub)).toEqual([]);
    expect(line(prompt)).toEqual([]);
    expect(line(top)).toEqual([{ kind: 'text', text: 'mine' }]);
  });

  it('shows the real reason when a result is an error', () => {
    const [done] = line({
      type: 'result',
      subtype: 'success',
      is_error: true,
      result: 'Invalid API key · Please run /login',
    });
    expect(done).toMatchObject({
      kind: 'done',
      isError: true,
      error: 'Invalid API key · Please run /login',
    });
  });
});

describe('a Claude turn', () => {
  it("asks for the coder's own words: the chat skips them", () => {
    expect(claudeRunner(base).args).toContain('--forward-subagent-text');
  });
});
