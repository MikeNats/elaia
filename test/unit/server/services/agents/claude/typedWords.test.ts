import { describe, expect, it } from 'vitest';
import { parseClaudeLine } from '@/server/services/agents/claude/output/readClaudeLine';
import { claudeArgs } from '@/server/services/agents/claude/start/startClaude';
import { eventHandler } from '@/server/services/agents/output/forwardToChat';
import type { AgentEvent } from '@/server/services/agents/chatAgent';
import type { ChatLine } from '@/shared';
import type { Store } from '@/server/store/saved';

const delta = (text: string, parent: string | null = null) =>
  JSON.stringify({
    type: 'stream_event',
    event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    parent_tool_use_id: parent,
  });

describe("Claude's words as it types them", () => {
  it('asks Claude for its words as they come', () => {
    const turn = { bin: 'claude', sessionId: null, permissionMode: 'default', prompt: 'hi' };
    const args = claudeArgs({ ...turn, allowedTools: [], readOnly: false });
    expect(args).toContain('--include-partial-messages');
  });

  it('reads a typed piece of text as words', () => {
    expect(parseClaudeLine(delta('Hello, fri'))).toEqual([{ kind: 'words', text: 'Hello, fri' }]);
  });

  it("a helper's words, and the other stream lines, are not words for you", () => {
    expect(parseClaudeLine(delta('inside a helper', 'toolu_1'))).toEqual([]);
    const stop = { type: 'stream_event', event: { type: 'message_delta', delta: { x: 1 } } };
    expect(parseClaudeLine(JSON.stringify(stop))).toEqual([]);
    const thinking = {
      type: 'stream_event',
      event: { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'hm' } },
    };
    expect(parseClaudeLine(JSON.stringify(thinking))).toEqual([]);
  });
});

describe("a turn's lines", () => {
  const store = { sessions: { set: () => undefined } } as unknown as Store;
  const ref = { project: '/p', thread: 't1' };
  const handler = (lines: ChatLine[], news: AgentEvent[], at: string) =>
    eventHandler({
      store,
      ref,
      folder: '/p',
      resumed: false,
      now: () => at,
      record: (e) => lines.push(...e),
      agents: (e) => news.push(e),
    });

  it('each line carries its turn; typed words are news, never a line', () => {
    const lines: ChatLine[] = [];
    const news: AgentEvent[] = [];
    handler(lines, news, 'T1').handle([
      { kind: 'words', text: 'Look' },
      { kind: 'text', text: 'Looking at the code.' },
      { kind: 'tool', name: 'Read', summary: 'a.ts' },
    ]);
    expect(lines.map((l) => [l.kind, l.turn])).toEqual([
      ['agent', 'T1'],
      ['tool', 'T1'],
    ]);
    expect(news).toEqual([
      { kind: 'words', text: 'Look', turn: 'T1' },
      { kind: 'text', text: 'Looking at the code.' },
    ]);
  });
});
