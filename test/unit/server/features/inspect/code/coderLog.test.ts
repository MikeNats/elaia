import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { agentLog, logEnd } from '@/server/features/inspect/code';

const line = (o: object) => `${JSON.stringify(o)}\n`;
const said = (parent: string | null, content: object[]) =>
  line({ type: 'assistant', parent_tool_use_id: parent, message: { content } });
// The chat's own words, the task it gave its coder, what the coder did, and a tool's output.
const MAIN = said(null, [{ type: 'text', text: 'MAIN-SAYS' }]);
const TASK = line({
  type: 'user',
  parent_tool_use_id: 'toolu_A',
  message: { content: [{ type: 'text', text: 'THE-TASK' }] },
});
const SAYS = said('toolu_A', [
  { type: 'text', text: 'I check the amount first.' },
  { type: 'tool_use', name: 'Edit', input: { file_path: 'src/refund.ts' } },
]);
const RUNS = said('toolu_A', [
  { type: 'tool_use', name: 'Bash', input: { command: 'npm test\nmore' } },
]);
const OUTPUT = line({
  type: 'user',
  parent_tool_use_id: 'toolu_A',
  message: { content: [{ type: 'tool_result', tool_use_id: 'x', content: 'TOOL-OUTPUT' }] },
});

const logFile = () => path.join(mkdtempSync(path.join(tmpdir(), 'elaia-agentlog-')), 'chat.log');

describe("the coder's words, from the chat's own log", () => {
  it("keeps only what the chat's agents wrote: their words and tool calls", () => {
    const file = logFile();
    writeFileSync(file, MAIN + TASK + SAYS + RUNS + OUTPUT);
    expect(agentLog(file, 0).text).toBe(
      'I check the amount first.\n→ Edit src/refund.ts\n→ Bash npm test',
    );
  });

  it('reads on from where it was, and says where to read next', () => {
    const file = logFile();
    writeFileSync(file, SAYS);
    const from = logEnd(file);
    appendFileSync(file, RUNS);
    const read = agentLog(file, from);
    expect(read.text).toBe('→ Bash npm test');
    expect(read.next).toBe(logEnd(file));
  });

  it('no log yet: nothing, and the place stays', () => {
    const none = path.join(tmpdir(), 'elaia-no-such-chat.log');
    expect(agentLog(none, 7)).toEqual({ text: '', next: 7 });
    expect(logEnd(none)).toBe(0);
  });

  it('a new log, shorter than the place: read from its start', () => {
    const file = logFile();
    writeFileSync(file, RUNS);
    expect(agentLog(file, 10_000).text).toBe('→ Bash npm test');
  });

  it('a big log: only its newest part', () => {
    const file = logFile();
    const old = said('toolu_A', [{ type: 'text', text: 'OLD '.repeat(500) }]);
    writeFileSync(file, old.repeat(200) + SAYS);
    const read = agentLog(file, 0);
    expect(read.text.endsWith('I check the amount first.\n→ Edit src/refund.ts')).toBe(true);
    expect(read.text.length).toBeLessThanOrEqual(20_000);
    expect(read.next).toBe(logEnd(file));
  });
});
