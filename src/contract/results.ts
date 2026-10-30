import { z } from 'zod';
import {
  CommandResultSchema,
  FinishedRunSchema,
  RuleToKeepSchema,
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
  'start-work': CommandResultSchema,
  close: CommandResultSchema,
  // The rules waiting for your Keep or Drop: their card comes at Close. Empty: no card.
  'rules-to-keep': z.array(RuleToKeepSchema),
  cancel: CommandResultSchema,
  'base-branch': text,
  'agent-command': textOrNull,
  'cannot-run-alone': textOrNull,
  'setup-next': SetupReplySchema,
  'setup-answer': SetupReplySchema,
  'plan-prompt': text,
  'ticket-rules': text,
  'push-prompt': text,
  // The words Elaia sends the ticket's chat for one Build: the chat runs them and waits.
  'build-prompt': text,
  'trust-items': z.array(RunnableSchema),
  // Your pick on the tool's question: lines to show, and a prompt for one agent turn (or null).
  answer: z.object({ said: z.array(z.string()), prompt: z.string().nullable() }),
} satisfies Record<CallName, z.ZodType>;

export type ResultOf<C extends CallName> = z.infer<(typeof RESULTS)[C]>;

// Calls that may run for many minutes (checks, e2e, an install): the plugin's tool times them.
// start-work may set up a database and a dev server before the worktree is ready.
export const LONG_CALLS: ReadonlySet<CallName> = new Set([
  'start-work',
  'setup-next',
  'setup-answer',
  'close',
  'cancel',
  'answer',
]);
