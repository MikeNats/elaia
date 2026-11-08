import { z } from 'zod';
import { isReservedChat, isSafeName } from './chat';

// Where a ticket is, in plain software words. Every workflow tool's plugin maps to these.
export const STAGES = [
  'new',
  'planning',
  'planned',
  'building',
  'checking',
  'reviewing',
  'testing',
  'ready',
  'pushed',
  'closed',
  'cancelled',
] as const;
export type Stage = (typeof STAGES)[number];

// paused: the tool paused its own coder; it waits.
export const BUILDER_STATES = ['idle', 'running', 'stalled', 'done', 'failed', 'paused'] as const;

const QaResultSchema = z.object({
  id: z.string(),
  result: z.enum(['pass', 'fail', 'cannot']),
  evidence: z.string(),
});

const httpUrl = z.string().regex(/^https?:\/\/\S+$/);

// Ticket ids go into paths and tool commands: only safe names, and none that
// Elaia keeps for its own chats.
export const TicketIdSchema = z
  .string()
  .refine(isSafeName, 'not a safe ticket id')
  .refine((id) => !isReservedChat(id), 'project, epic-… and todo-… are kept for Elaia chats');

// One ticket, the same shape for every tool. "ready" means review clean and QA done.
export const TicketSchema = z.object({
  id: TicketIdSchema,
  title: z.string().nullable(),
  created: z.string().nullable(),
  stage: z.enum(STAGES),
  // The tool's own one line about the ticket, for tooltips.
  summary: z.string(),
  // A background run is on now.
  working: z.boolean(),
  // Why the tool stopped and waits for you; null when it does not.
  waitsForYou: z.string().nullable(),
  builder: z.enum(BUILDER_STATES),
  commits: z.array(z.string()),
  checks: z.enum(['passed', 'failed']).nullable(),
  review: z.object({
    state: z.enum(['none', 'running', 'clean', 'blocking']),
    findings: z.array(z.string()),
  }),
  criteria: z.array(z.object({ id: z.string(), text: z.string() })),
  qa: z.object({
    state: z.enum(['none', 'running', 'passed', 'failed']),
    results: z.array(QaResultSchema),
    // The criteria a passed QA left for you to test yourself, by id. An older plugin sends none.
    unchecked: z.array(z.string()).optional(),
  }),
  // Work began: the worktree is made and the plan is registered.
  started: z.boolean(),
  specPath: z.string().nullable(),
  planPath: z.string().nullable(),
  worktree: z.string().nullable(),
  branch: z.string().nullable(),
  prUrl: z.string().nullable(),
  // Where the ticket's app runs now (http or https), for Open the app. Null when it is not running.
  appUrl: httpUrl.nullable().default(null),
  // The id of the tool's own step this ticket is at (from describe's stages). Null: not given.
  step: z.string().nullable().default(null),
  // The optional steps (from describe's stages) this ticket used, by id. An older plugin sends none.
  usedSteps: z.array(z.string()).default([]),
  // Every change so far, oldest first, in plain words. Each is one line in the ticket's chat.
  moves: z.array(z.object({ key: z.string(), at: z.string(), text: z.string() })).default([]),
  // Rules its agents learned, waiting for you to keep or drop when it closes. An older plugin sends none.
  rulesToDecide: z.array(z.string()).default([]),
});
export type Ticket = z.infer<typeof TicketSchema>;

export const isEnded = (t: Ticket) => t.stage === 'closed' || t.stage === 'cancelled';

// A background run that ended. `role` is build, review or qa; `key` names this one run.
export const FinishedRunSchema = z.object({
  role: z.string(),
  key: z.string(),
  startedAt: z.string(),
  // When it ended, so its line lands in order with the ticket's moves.
  endedAt: z.string().optional(),
  log: z.string(),
  exitCode: z.number().nullable(),
});
export type FinishedRun = z.infer<typeof FinishedRunSchema>;

// One limit window of an agent's plan, as its provider reported it: how much is used (0 to 1)
// and when it resets. Any provider fits this shape; each agent adapter fills it in its own way.
export const LimitWindowSchema = z.object({
  id: z.string(),
  label: z.string(),
  used: z.number(),
  resetsAt: z.string().nullable(),
});
export type LimitWindow = z.infer<typeof LimitWindowSchema>;

// The latest limits one provider reported, and when.
export const ProviderLimitsSchema = z.object({
  provider: z.string(),
  at: z.string(),
  windows: z.array(LimitWindowSchema),
});
export type ProviderLimits = z.infer<typeof ProviderLimitsSchema>;

// Tokens the tool's background runs spent on one ticket.
export const TokenRowSchema = z.object({
  ticket: z.string(),
  runs: z.number(),
  durationMs: z.number().nullable(),
  tokensIn: z.number().nullable(),
  tokensOut: z.number().nullable(),
  tokensCacheRead: z.number().nullable().optional(),
  tokensCacheWrite: z.number().nullable().optional(),
});
export type TokenRow = z.infer<typeof TokenRowSchema>;

// Tokens one chat thread spent, summed over its turns.
export interface ChatTokens {
  in: number;
  out: number;
  cacheRead: number;
  cacheWrite: number;
  costUsd: number;
}

// The key of the project's all-time total of every chat, in the same token file. No chat can
// have this name, and Clear never resets it.
export const ALL_CHATS = '*';
