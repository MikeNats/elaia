import { z } from 'zod';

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
