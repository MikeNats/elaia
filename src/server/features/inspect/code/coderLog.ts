import { closeSync, fstatSync, openSync, readSync, statSync } from 'node:fs';

// What the agents a chat started (its coder) did, read from the chat's own stream-json log a
// piece at a time: their words and tool calls. The chat's own lines are left out.

export interface AgentLog {
  text: string;
  // Where the next read starts: just after the last whole line read.
  next: number;
}

const MAX_READ = 256 * 1024;
const MAX_TEXT = 20_000;
const MAX_SHORT = 120;

interface Block {
  type?: unknown;
  text?: unknown;
  name?: unknown;
  input?: unknown;
}

const textOf = (value: unknown) => (typeof value === 'string' ? value : undefined);

// What a tool call is about: its file, its path, its command's first line, or its search.
function shortOf(input: unknown): string {
  if (!input || typeof input !== 'object') return '';
  const i = input as Record<string, unknown>;
  const command = textOf(i.command)?.split('\n')[0]?.slice(0, MAX_SHORT);
  return textOf(i.file_path) ?? textOf(i.path) ?? command ?? textOf(i.pattern) ?? '';
}

function blockLines(block: Block): string[] {
  if (block?.type === 'text' && typeof block.text === 'string') {
    const text = block.text.trim();
    return text ? [text] : [];
  }
  if (block?.type === 'tool_use' && typeof block.name === 'string') {
    return [`→ ${block.name} ${shortOf(block.input)}`.trimEnd()];
  }
  return [];
}

// Only what a started agent wrote: its lines name the call that started it.
function agentLines(line: string): string[] {
  let event: { type?: unknown; parent_tool_use_id?: unknown; message?: { content?: unknown } };
  try {
    event = JSON.parse(line);
  } catch {
    return [];
  }
  if (event?.type !== 'assistant' || typeof event.parent_tool_use_id !== 'string') return [];
  const content = event.message?.content;
  return Array.isArray(content) ? (content as Block[]).flatMap(blockLines) : [];
}

export function agentLog(file: string, since: number): AgentLog {
  let fd: number;
  try {
    fd = openSync(file, 'r');
  } catch {
    // No turn ran in this chat yet.
    return { text: '', next: since };
  }
  try {
    const size = fstatSync(fd).size;
    // A new log (shorter than the place): read it from its start.
    const start = since > size ? 0 : since;
    // Only the newest part: a note is about now.
    const from = Math.max(start, size - MAX_READ);
    const buffer = Buffer.alloc(size - from);
    readSync(fd, buffer, 0, buffer.length, from);
    const end = buffer.lastIndexOf(0x0a);
    if (end === -1) return { text: '', next: from };
    // Begun inside a line: that line's start is left out.
    const first = from > start ? buffer.indexOf(0x0a) + 1 : 0;
    const lines = buffer.subarray(first, end).toString('utf8').split('\n');
    const text = lines.flatMap(agentLines).join('\n');
    return { text: text.length > MAX_TEXT ? text.slice(-MAX_TEXT) : text, next: from + end + 1 };
  } finally {
    closeSync(fd);
  }
}

// Where the log ends now: Inspect reads only what comes after.
export function logEnd(file: string): number {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
}
