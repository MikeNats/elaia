import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { claudeRunner, type AgentEvent } from '@/server/services/agents';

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

  it('counts cached tokens, not only input_tokens', () => {
    const done = run('turn').at(-1);
    expect(done).toMatchObject({
      kind: 'done',
      isError: false,
      sessionId: '1e0376de-5fc4-4e2e-afa9-cdf0da31174e',
      tokens: { in: 4, out: 124, cacheRead: 27951, cacheWrite: 28168 },
    });
  });

  it('reports each denied tool once, with a rule that allows it', () => {
    const done = run('deny').at(-1);
    expect(done).toMatchObject({ kind: 'done', denied: [{ tool: 'Write', allow: 'Write' }] });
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
      ELAIA_READ_ONLY: '1',
      BASH_MAX_TIMEOUT_MS: '1800000',
      ELAIA_PAUSE_FILE: '',
      ELAIA_LIVE_FILE: '',
    });
    expect(adapter.args).not.toContain('hi');
    expect(adapter.input).toBe('hi');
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
    });
  });

  it('without photos sends plain text, as before', () => {
    const adapter = claudeRunner({ ...base, images: [] });
    expect(adapter.args).not.toContain('--input-format');
    expect(adapter.input).toBe('hi');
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

  it('builds allow rules from every real command in a chain', () => {
    const [done] = line({
      type: 'result',
      subtype: 'success',
      permission_denials: [
        {
          tool_name: 'Bash',
          tool_input: { command: 'cd /repo && NODE_ENV=test npm test | tee out.txt' },
        },
      ],
    });
    expect(done).toMatchObject({
      denied: [
        { tool: 'Bash', allow: 'Bash(cd /repo),Bash(NODE_ENV=test npm test),Bash(tee out.txt)' },
      ],
    });
  });

  it('builds allow rules from the full command, not the short summary', () => {
    const command =
      'cd /repo && npm run build && npm test -- --coverage && git add -A && ' +
      'git commit -m "feat: block other spellings of risky commands in auto mode!" && ' +
      'node scripts/check.mjs && make lint';
    const [done] = line({
      type: 'result',
      subtype: 'success',
      permission_denials: [{ tool_name: 'Bash', tool_input: { command } }],
    });
    expect(done).toMatchObject({
      denied: [{ tool: 'Bash', allow: expect.stringContaining('Bash(make lint:*)') }],
    });
  });
});

describe('what Inspect needs from a Claude turn', () => {
  it("asks for the coder's own words: Inspect reads them, the chat skips them", () => {
    expect(claudeRunner(base).args).toContain('--forward-subagent-text');
  });

  it('a copy of a session: --fork-session right after the resume, and only with one', () => {
    const args = claudeRunner({ ...base, sessionId: 'abc', fork: true }).args;
    const at = args.indexOf('--resume');
    expect(args.slice(at, at + 3)).toEqual(['--resume', 'abc', '--fork-session']);
    expect(claudeRunner({ ...base, fork: true }).args).not.toContain('--fork-session');
    expect(claudeRunner({ ...base, sessionId: 'abc' }).args).not.toContain('--fork-session');
  });
});
