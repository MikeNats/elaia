import { z } from 'zod';

// A plugin is a command: Elaia writes one request on its stdin, it prints one answer on stdout.
export const CONTRACT = 1;

export const CALLS = [
  'describe',
  'detect',
  'tickets',
  'ticket',
  'tokens',
  'runs',
  'create',
  'next',
  'start-work',
  'start-build',
  'close',
  'cancel',
  'base-branch',
  'agent-command',
  'cannot-run-alone',
  'setup-status',
  'install',
  'setup-steps',
  'run-setup-step',
  'setup-findings',
  'keep-finding',
  'change-finding',
  'setup-files',
  'setup-prompt',
  'plan-prompt',
  'ticket-rules',
  'push-prompt',
  'trust-items',
] as const;
export type CallName = (typeof CALLS)[number];

export const RequestSchema = z.object({
  contract: z.literal(CONTRACT),
  call: z.enum(CALLS),
  // The project folder; empty for describe.
  project: z.string(),
  args: z.record(z.string(), z.unknown()).default({}),
});
export type PluginRequest = z.infer<typeof RequestSchema>;

export const AnswerSchema = z.discriminatedUnion('ok', [
  z.object({ contract: z.literal(CONTRACT), ok: z.literal(true), result: z.unknown() }),
  z.object({ contract: z.literal(CONTRACT), ok: z.literal(false), error: z.string() }),
]);
