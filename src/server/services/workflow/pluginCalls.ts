import { z } from 'zod';
import {
  FinishedRunSchema,
  TicketIdSchema,
  TicketSchema,
  TokenRowSchema,
  SettingSchema,
} from '@/shared';

import { ChatToolsSchema, CommandResultSchema, DescribeSchema } from './pluginShapes';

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
  // The lines after place `since`, and the place to ask from next time.
  'live-lines': z.object({ lines: z.array(z.string()), next: z.number().int().min(0) }),
  // The new ticket's id: the same rule as every ticket id.
  create: z.object({ id: TicketIdSchema }),
  'start-work': CommandResultSchema,
  close: CommandResultSchema,
  cancel: CommandResultSchema,
  'base-branch': text,
  'cannot-run-alone': textOrNull,
  'plan-prompt': text,
  'ticket-rules': text,
  'push-prompt': text,
  // The words Elaia sends the ticket's chat for one Build: the build then runs outside the chat.
  'build-prompt': text,
  // How the tool wants this project's chats to write. Empty: no wish.
  'chat-style': text,
  // True: no design questions and no approvals; every ticket ends in a PR.
  'on-the-loop': z.boolean(),
  // The model chats use when you have not picked one. Empty: the agent picks.
  'chat-model': text,
  // The model the push turn uses when you have not picked one. Empty: the agent picks.
  'push-model': text,
  // Every setting a person may change, and the answer to changing one.
  settings: z.array(SettingSchema),
  'set-setting': CommandResultSchema,
  // Paths no agent may write in this project (its settings and rules), as full paths.
  locked: z.array(z.string()),
  // Only a person's click adds a rule.
  'add-rule': CommandResultSchema,
  // Null: this folder's chats get nothing more.
  'chat-tools': ChatToolsSchema.nullable(),
} satisfies Record<CallName, z.ZodType>;

export type ResultOf<C extends CallName> = z.infer<(typeof RESULTS)[C]>;

// Calls that may run for many minutes (checks, e2e): the plugin's tool times them.
// start-work may set up a database and a dev server before the worktree is ready.
export const LONG_CALLS: ReadonlySet<CallName> = new Set(['start-work', 'close', 'cancel']);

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
  'cannot-run-alone',
  'plan-prompt',
  'ticket-rules',
  'push-prompt',
  'build-prompt',
  'chat-style',
  'on-the-loop',
  'chat-model',
  'push-model',
  'settings',
  'set-setting',
  'locked',
  'add-rule',
  // The servers, hooks and rules a ticket chat in one folder starts with.
  'chat-tools',
] as const;
export type CallName = (typeof CALLS)[number];
