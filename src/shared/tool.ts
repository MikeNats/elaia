import { z } from 'zod';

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
