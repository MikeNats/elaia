import { z } from 'zod';

// Every line Claude prints is checked against the shape below. A line that fails is dropped.
export function readLine(raw: string): ClaudeLine | null {
  if (!raw.trim().startsWith('{')) return null;
  try {
    const line = ClaudeLine.safeParse(JSON.parse(raw));
    return line.success ? line.data : null;
  } catch {
    return null;
  }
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
  // On task_* lines: the Agent call they are about, what it does now, if it runs in the
  // background, and which kind of agent it is (an agent's steps only).
  tool_use_id: z.string().optional(),
  description: z.string().optional(),
  is_backgrounded: z.boolean().optional(),
  subagent_type: z.string().optional(),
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
  // On a stream_event line: a piece of a message being typed. Only typed text is read.
  event: z
    .object({
      type: z.string(),
      delta: z.object({ type: z.string().optional(), text: z.string().optional() }).optional(),
    })
    .optional(),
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
