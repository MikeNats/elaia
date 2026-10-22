import { z } from 'zod';
import {
  CommandResultSchema,
  FinishedRunSchema,
  NextEventSchema,
  RunnableSchema,
  SetupReplySchema,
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
  'setup-next': SetupReplySchema,
  'setup-answer': SetupReplySchema,
  'plan-prompt': text,
  'ticket-rules': text,
  'push-prompt': text,
  'trust-items': z.array(RunnableSchema),
  // Your pick on the tool's question: lines to show, and a prompt for one agent turn (or null).
  answer: z.object({ said: z.array(z.string()), prompt: z.string().nullable() }),
  pause: CommandResultSchema,
  resume: CommandResultSchema,
  // What the running coder said since `since` (a place in its log), and where to read on.
  'live-log': z.object({ text: z.string(), next: z.number().int().min(0) }),
} satisfies Record<CallName, z.ZodType>;

export type ResultOf<C extends CallName> = z.infer<(typeof RESULTS)[C]>;

// Calls that may run for many minutes (checks, e2e, an install): the plugin's tool times them.
// start-build may wait for a dev server before the coder starts.
export const LONG_CALLS: ReadonlySet<CallName> = new Set([
  'next',
  'start-work',
  'start-build',
  'setup-next',
  'setup-answer',
  'close',
  'cancel',
  'answer',
  // pause waits for the coder's step to end; resume starts the coder again.
  'pause',
  'resume',
]);
