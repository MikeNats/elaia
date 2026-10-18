import { z } from 'zod';
import {
  CommandResultSchema,
  FinishedRunSchema,
  NextEventSchema,
  RunnableSchema,
  SetupFindingSchema,
  SetupItemSchema,
  SetupStepSchema,
  TicketIdSchema,
  TicketSchema,
  TokenRowSchema,
} from '@/shared';
import { DescribeSchema } from './describe';
import type { CallName } from './protocol';

const text = z.string();
const textOrNull = z.string().nullable();

// The answer each call must give. Anything else is refused with the call's name.
export const RESULTS = {
  describe: DescribeSchema,
  detect: z.object({ installed: z.boolean() }),
  tickets: z.array(TicketSchema),
  ticket: TicketSchema.nullable(),
  tokens: z.array(TokenRowSchema),
  // For each ticket asked about, by id: its background runs that ended.
  runs: z.record(z.string(), z.array(FinishedRunSchema)),
  // The new ticket's id: the same rule as every ticket id.
  create: z.object({ id: TicketIdSchema }),
  next: z.array(NextEventSchema),
  'start-work': CommandResultSchema,
  'start-build': CommandResultSchema,
  close: CommandResultSchema,
  cancel: CommandResultSchema,
  'base-branch': text,
  'agent-command': textOrNull,
  'cannot-run-alone': textOrNull,
  'setup-status': z.array(SetupItemSchema),
  install: CommandResultSchema,
  'setup-steps': z.array(SetupStepSchema),
  'run-setup-step': CommandResultSchema,
  'setup-findings': z.array(SetupFindingSchema),
  'keep-finding': CommandResultSchema,
  'change-finding': text,
  'setup-files': z.array(z.string()),
  'setup-prompt': text,
  'plan-prompt': text,
  'ticket-rules': text,
  'push-prompt': text,
  'trust-items': z.array(RunnableSchema),
} satisfies Record<CallName, z.ZodType>;

export type ResultOf<C extends CallName> = z.infer<(typeof RESULTS)[C]>;

// Calls that may run for many minutes (checks, e2e, an install): the plugin's tool times them.
// start-build may wait for a dev server before the coder starts.
export const LONG_CALLS: ReadonlySet<CallName> = new Set([
  'next',
  'start-work',
  'start-build',
  'install',
  'run-setup-step',
  'setup-findings',
  'keep-finding',
  'change-finding',
  'close',
  'cancel',
]);
