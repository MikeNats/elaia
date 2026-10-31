import { RESULTS, type CallName, type ResultOf } from '@/server/services/tools/calls';

// What an MCP tool gives back.
export interface ToolResult {
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  content?: { type: string; text?: string }[];
}

const textOf = (res: ToolResult) =>
  (res.content ?? [])
    .map((c) => (c.type === 'text' ? (c.text ?? '') : ''))
    .join('\n')
    .trim();

// The tool's result: `{ result }` in its structured content, or its text read as JSON.
// An error result is shown in the plugin's own words.
export function unwrap(plugin: string, call: CallName, res: ToolResult): unknown {
  if (res.isError) throw new Error(textOf(res) || `The ${plugin} plugin could not do ${call}.`);
  if (res.structuredContent && 'result' in res.structuredContent)
    return res.structuredContent.result;
  try {
    return JSON.parse(textOf(res));
  } catch {
    throw new Error(`The ${plugin} plugin did not answer ${call} with JSON.`);
  }
}

// The answer, checked against Elaia's shape for this call.
export function checked<C extends CallName>(plugin: string, call: C, raw: unknown): ResultOf<C> {
  const result = RESULTS[call].safeParse(raw);
  if (result.success) return result.data as ResultOf<C>;
  const why = result.error.message.slice(0, 300);
  throw new Error(`The ${plugin} plugin answered ${call} in a shape Elaia cannot read: ${why}`);
}
