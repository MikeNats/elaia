import { z } from 'zod';

// A plugin is an MCP server (stdio). Each call below is one of its tools: Elaia calls it with
// { project, args } and reads { result } from its structured content.
export const CONTRACT = 4;

export const CALLS = [
  'describe',
  'detect',
  'tickets',
  'ticket',
  'tokens',
  'runs',
  'create',
  'start-work',
  'close',
  // The rules the tool learned in a ticket that wait for your Keep or Drop, read at Close.
  'rules-to-keep',
  'cancel',
  'base-branch',
  'agent-command',
  'cannot-run-alone',
  'setup-next',
  'setup-answer',
  'plan-prompt',
  'ticket-rules',
  'push-prompt',
  'build-prompt',
  'trust-items',
  'answer',
] as const;
export type CallName = (typeof CALLS)[number];

// What every tool gets: the project folder (empty for describe) and the call's own arguments.
export const ToolInputSchema = z.object({
  project: z.string(),
  args: z.record(z.string(), z.unknown()).default({}),
});
