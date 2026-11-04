import { z } from 'zod';
import type { ChatTokens } from '@/shared';
import type { AgentEvent } from '@/server/services/agents/chatAgent';

export function readLine(raw: string): ClaudeLine | null {
  if (!raw.trim().startsWith('{')) return null;
  try {
    const line = ClaudeLine.safeParse(JSON.parse(raw));
    return line.success ? line.data : null;
  } catch {
    return null;
  }
}

export function parseClaudeLine(raw: string): AgentEvent[] {
  const line = readLine(raw);
  return line ? eventsOf(line) : [];
}

export function eventsOf(line: ClaudeLine): AgentEvent[] {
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

// Claude's running totals for its whole session, helper agents too. A resumed Claude goes on from
// the old ones, so the store keeps only the new part.
export function totalsOf(line: Pick<ClaudeLine, 'modelUsage' | 'total_cost_usd'>): ChatTokens {
  const models = Object.values(line.modelUsage ?? {});
  const sum = (key: string) => models.reduce((n, m) => n + num(m, key), 0);
  return {
    in: sum('inputTokens'),
    out: sum('outputTokens'),
    cacheRead: sum('cacheReadInputTokens'),
    cacheWrite: sum('cacheCreationInputTokens'),
    costUsd: line.total_cost_usd ?? 0,
  };
}

function resultEvent(line: ClaudeLine): AgentEvent {
  const isError = line.is_error === true || line.subtype !== 'success';
  return {
    kind: 'done',
    sessionId: line.session_id ?? null,
    isError,
    tokens: totalsOf(line),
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

// Loose shapes: Claude adds fields often, and we read only these.
const Block = z.object({
  type: z.string(),
  text: z.string().optional(),
  name: z.string().optional(),
  input: z.unknown().optional(),
  is_error: z.boolean().optional(),
  content: z.unknown().optional(),
  // A tool call's id, and the call a tool result answers: how a started agent is followed.
  id: z.string().optional(),
  tool_use_id: z.string().optional(),
});

export const ClaudeLine = z.object({
  type: z.string(),
  subtype: z.string().optional(),
  session_id: z.string().optional(),
  // Set on lines a subagent printed through the Task tool.
  parent_tool_use_id: z.string().nullable().optional(),
  result: z.string().optional(),
  // On the init line: the real model, and the slash commands. Read loosely, so an odd value
  // never loses the line's session.
  model: z.unknown().optional(),
  slash_commands: z.unknown().optional(),
  message: z
    .object({
      // One API call; its lines repeat the same id and usage.
      id: z.string().optional(),
      content: z.array(Block).or(z.string()),
      usage: z.record(z.string(), z.unknown()).optional(),
    })
    .optional(),
  is_error: z.boolean().optional(),
  total_cost_usd: z.number().optional(),
  modelUsage: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
  permission_denials: z
    .array(z.object({ tool_name: z.string(), tool_input: z.unknown() }))
    .optional(),
  // On a rate_limit_event line: each limit window, how much of it is used (0 to 1), and when
  // it resets (seconds since 1970).
  rate_limit_info: z
    .object({
      unifiedWindows: z
        .record(
          z.string(),
          z.object({ utilization: z.number(), resetsAt: z.number().nullable().optional() }),
        )
        .optional(),
    })
    .optional(),
});
export type ClaudeLine = z.infer<typeof ClaudeLine>;

// The init line: the session, then the real model and the slash commands (strings only).
export function initOf(line: ClaudeLine): AgentEvent[] {
  const session = line.session_id ? [{ kind: 'session' as const, sessionId: line.session_id }] : [];
  const model = typeof line.model === 'string' ? line.model : null;
  const all: unknown[] = Array.isArray(line.slash_commands) ? line.slash_commands : [];
  const slashCommands = all.filter((c): c is string => typeof c === 'string');
  return [...session, { kind: 'init', model, slashCommands }];
}

// Claude's names for its windows, in words. A window it adds later shows under its own name.
const WINDOW_LABELS: Record<string, string> = {
  five_hour: 'Session (5h)',
  seven_day: 'Week',
  seven_day_opus: 'Week (Opus)',
  seven_day_sonnet: 'Week (Sonnet)',
};

export function limitsOf(line: ClaudeLine): AgentEvent[] {
  const windows = Object.entries(line.rate_limit_info?.unifiedWindows ?? {}).map(([id, w]) => ({
    id,
    label: WINDOW_LABELS[id] ?? id.replace(/_/g, ' '),
    used: w.utilization,
    resetsAt: w.resetsAt ? new Date(w.resetsAt * 1000).toISOString() : null,
  }));
  return windows.length > 0 ? [{ kind: 'limits', provider: 'Claude', windows }] : [];
}

const num = (record: Record<string, unknown> | undefined, key: string) =>
  typeof record?.[key] === 'number' ? (record[key] as number) : 0;

// This turn's tokens so far: the main agent's calls, each counted once.
export function tokensSoFar(
  line: ClaudeLine,
  calls: Map<string, Record<string, unknown>>,
): AgentEvent | null {
  const usage = line.message?.usage;
  const id = line.message?.id;
  if (line.type !== 'assistant' || line.parent_tool_use_id || !usage || !id) return null;
  calls.set(id, usage);
  const sum = (key: string) => [...calls.values()].reduce((n, u) => n + num(u, key), 0);
  return {
    kind: 'tokens',
    tokens: {
      in: sum('input_tokens'),
      out: sum('output_tokens'),
      cacheRead: sum('cache_read_input_tokens'),
      cacheWrite: sum('cache_creation_input_tokens'),
    },
  };
}

// The input of Claude Code's pop-up question tool, which cannot open inside Elaia.
const AskInput = z.object({
  questions: z.array(
    z.object({
      question: z.string(),
      options: z.array(z.object({ label: z.string() })).optional(),
    }),
  ),
});

export const ASK_TOOL = 'AskUserQuestion';

// If Claude still tried the pop-up, its question is not lost: it becomes a text question, with
// its options as a list. The same question asked twice shows once.
export function askedQuestions(inputs: unknown[]): AgentEvent[] {
  const texts = inputs.flatMap((input) => {
    const parsed = AskInput.safeParse(input);
    if (!parsed.success) return [];
    return parsed.data.questions.map((q) => {
      const labels = (q.options ?? []).map((o) => `- ${o.label}`);
      return labels.length >= 2 ? `${q.question}\n\n${labels.join('\n')}` : q.question;
    });
  });
  return [...new Set(texts)].map((text): AgentEvent => ({ kind: 'text', text }));
}

// One short line that says what a tool call did, for "show details".
export function summarizeInput(name: string, input: unknown): string {
  const fields =
    typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  const pick = (key: string) => (typeof fields[key] === 'string' ? (fields[key] as string) : null);
  const main =
    pick('command') ?? pick('file_path') ?? pick('pattern') ?? pick('url') ?? pick('description');
  return clip(main ?? JSON.stringify(input) ?? name, 160);
}

export function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}
