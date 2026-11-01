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
  // What a ticket's coder said and did lately, as plain lines.
  'live-lines',
  'create',
  'start-work',
  'close',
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
] as const;
export type CallName = (typeof CALLS)[number];
