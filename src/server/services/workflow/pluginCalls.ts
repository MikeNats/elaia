import { z } from 'zod';
import {
  isSafeName,
  FinishedRunSchema,
  TicketIdSchema,
  TicketSchema,
  TokenRowSchema,
  SettingSchema,
} from '@/shared';

// Shapes a workflow tool's plugin sends and gets, besides the ticket itself.

// What a ticket's own chat is told to plan: the ask, and its epic when it has one.
export const TicketBriefSchema = z.object({
  id: z.string(),
  title: z.string(),
  brief: z.string(),
  epic: z.object({ title: z.string(), file: z.string(), sources: z.array(z.string()) }).nullable(),
});
export type TicketBrief = z.infer<typeof TicketBriefSchema>;

// Which ticket a ticket chat belongs to, and where its worktree is.
export const TicketPlaceSchema = z.object({
  id: z.string(),
  title: z.string(),
  worktree: z.string().nullable(),
  branch: z.string().nullable(),
});
export type TicketPlace = z.infer<typeof TicketPlaceSchema>;

export const CommandResultSchema = z.object({
  code: z.number(),
  stdout: z.string(),
  stderr: z.string(),
});
export type CommandResult = z.infer<typeof CommandResultSchema>;

// A plugin's id. Never `none`: an older Elaia saved that for a project with no workflow tool.
export const PluginIdSchema = z
  .string()
  .refine(isSafeName, 'not a safe id: use letters, digits, dots, dashes and underscores')
  .refine((id) => id !== 'none', 'none is kept for a project with no workflow tool');

// What a plugin says about itself, once: names, folders, rules. Paths are relative to a project.
// An older plugin sends more (its block rules): extra fields are dropped, and it still loads.
export const DescribeSchema = z.object({
  id: PluginIdSchema,
  name: z.string().min(1),
  // Where the tool writes when a ticket moves, so Elaia can watch it; null to rely on the timer.
  watch: z.object({ dir: z.string(), files: z.string() }).nullable(),
  docsDir: z.string(),
  // The tool's own commands the chats may run without asking (Claude permission rules).
  allowedTools: z.array(z.string()),
  // Told to every chat: how to run the tool, and how to set up a project.
  chatRules: z.string(),
  // Where the planning chat writes a ticket's plan; {id} stands for the ticket.
  planFile: z.string(),
  // The tool's own steps, in order, with plain labels: the right panel draws them. Optional.
  // `shows`: what that step lists when opened. Elaia reads these facts from the ticket.
  stages: z
    .array(
      z.object({
        id: z.string().min(1),
        label: z.string().min(1),
        shows: z.enum(['commits', 'checks', 'review']).optional(),
        // Drawn only for a ticket at this step, or one that used it. An older plugin sends none.
        optional: z.boolean().optional(),
      }),
    )
    .default([]),
});
export type PluginInfo = z.infer<typeof DescribeSchema>;

// What a tool gives a chat in one folder: MCP servers to start, and Claude hooks (matcher and
// shell command). `readOnly`: servers that only read, so they still work while a coder works.
export const ChatToolsSchema = z.object({
  servers: z.record(z.string(), z.object({ command: z.string(), args: z.array(z.string()) })),
  readOnly: z.array(z.string()),
  hooks: z.array(z.object({ matcher: z.string(), command: z.string() })),
  rules: z.string(),
});
export type ChatTools = z.infer<typeof ChatToolsSchema>;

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

// The usual ways a command line names one program: by name, by a path, after env or xargs.
// Claude matches a rule as text, so each way needs its own rule.
export const headsOf = (program: string): string[] => [
  program,
  `*/${program}`,
  `env *${program}`,
  `xargs *${program}`,
];

// One Bash rule per head, each followed by the same rest.
export const spellings = (heads: string[], rest: string): string[] =>
  heads.map((head) => `Bash(${rest === '' ? head : `${head} ${rest}`})`);
