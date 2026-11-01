import type { AgentEvent } from '../types';
import { askedQuestions, ASK_TOOL } from './askQuestion';
import { initOf } from './firstLine';
import { limitsOf } from './limits';
import { Line } from './lineShape';
import { clip, summarizeInput } from '../summary';

export function readLine(raw: string): Line | null {
  if (!raw.trim().startsWith('{')) return null;
  try {
    const line = Line.safeParse(JSON.parse(raw));
    return line.success ? line.data : null;
  } catch {
    return null;
  }
}

export function parseClaudeLine(raw: string): AgentEvent[] {
  const line = readLine(raw);
  return line ? eventsOf(line) : [];
}

export function eventsOf(line: Line): AgentEvent[] {
  if (line.type === 'system' && line.subtype === 'init') return initOf(line);
  if (line.type === 'system' && line.subtype === 'compact_boundary') return [{ kind: 'compacted' }];
  if (line.type === 'rate_limit_event') return limitsOf(line);
  if (line.type === 'result') {
    const refused = line.permission_denials ?? [];
    const asked = refused.filter((d) => d.tool_name === ASK_TOOL).map((d) => d.tool_input);
    return [...askedQuestions(asked), resultEvent(line)];
  }
  // Only the main agent's own work. A subagent's lines and its Task prompt are not words for you.
  if (line.parent_tool_use_id) return [];
  const content = line.message?.content;
  if (!Array.isArray(content)) return [];
  const spoken = line.type === 'assistant';
  return content.flatMap((block): AgentEvent[] => {
    if (block.type === 'text' && spoken && block.text?.trim()) {
      return [{ kind: 'text', text: block.text }];
    }
    if (block.type === 'tool_use' && block.name) {
      return [{ kind: 'tool', name: block.name, summary: summarizeInput(block.name, block.input) }];
    }
    if (block.type === 'tool_result') {
      return [
        { kind: 'tool-result', isError: block.is_error ?? false, text: resultText(block.content) },
      ];
    }
    return [];
  });
}

function resultEvent(line: Line): AgentEvent {
  const usage = line.usage ?? {};
  const num = (key: string) => (typeof usage[key] === 'number' ? (usage[key] as number) : 0);
  const isError = line.is_error === true || line.subtype !== 'success';
  return {
    kind: 'done',
    sessionId: line.session_id ?? null,
    isError,
    tokens: {
      in: num('input_tokens'),
      out: num('output_tokens'),
      cacheRead: num('cache_read_input_tokens'),
      cacheWrite: num('cache_creation_input_tokens'),
      costUsd: line.total_cost_usd ?? 0,
    },
    // An error result carries its reason in `result` (a login or API failure, say).
    error: isError
      ? line.result?.trim() || `the turn ended with ${line.subtype ?? 'an error'}`
      : null,
  };
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return clip(content, 300);
  if (!Array.isArray(content)) return '';
  const texts = content.map((c) => (c && typeof c.text === 'string' ? c.text : ''));
  return clip(texts.join(' '), 300);
}
